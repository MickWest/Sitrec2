/**
 * Module: client-side upload/rehost transport.
 *
 * Responsibilities:
 * - Upload buffers to the backend using direct POST or presigned S3 URLs.
 * - Orchestrate multipart uploads for large objects.
 * - Surface upload progress and normalize server responses.
 * - Return stable object references (preferred) or compatibility URLs to callers.
 */
import {assert} from "./assert";
import {isAdmin, SITREC_SERVER} from "./configUtils";
import {Globals, withTestUser} from "./Globals";
import {showError} from "./showError";
import {initUploadProgress, updateUploadProgress} from "./utils";
import {getEnvBool, getEnvNumber} from "./envUtils";

async function computeContentHash(data) {
    let buffer;
    if (typeof data === 'string') {
        buffer = new TextEncoder().encode(data);
    } else if (data instanceof ArrayBuffer) {
        buffer = data;
    } else if (data.buffer instanceof ArrayBuffer) {
        buffer = data.buffer;
    } else {
        return null;
    }

    // crypto.subtle is only available in secure contexts (HTTPS or localhost).
    // Fall back to a simple non-crypto hash for HTTP origins like local.metabunk.org.
    if (crypto.subtle) {
        const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        return hashArray.slice(0, 6).map(b => b.toString(16).padStart(2, '0')).join('');
    }

    // Simple FNV-1a-inspired hash fallback (not cryptographic, just for dedup fingerprinting)
    const bytes = new Uint8Array(buffer);
    let h = 0x811c9dc5;
    for (let i = 0; i < bytes.length; i++) {
        h ^= bytes[i];
        h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0').slice(0, 12);
}

/**
 * Sends one upload request. The promise settles for every way that a request can end.
 *
 * A request ends with exactly one of four events: "load", "error", "timeout" or "abort".
 * Chrome reports a network-level timeout (net::ERR_TIMED_OUT) as "timeout", not as "error",
 * and it does so when xhr.timeout is 0. This is not in the XMLHttpRequest standard, where
 * "timeout" comes only from the timeout attribute. It is in Chromium's code: in
 * XMLHttpRequest::DidFail (xml_http_request.cc), an error for which
 * ResourceError::IsTimeout() is true goes to HandleDidTimeout(), and IsTimeout() is only
 * "error code == net::ERR_TIMED_OUT". An upload that listens only for "load" and "error"
 * then never settles, and the save that waits for it stays on the SAVING screen with all
 * input blocked.
 *
 * Resolves with the request on "load" at any HTTP status. The caller checks the status.
 *
 * @param {string} method
 * @param {string} url
 * @param {*} body
 * @param {{headers?: Object<string, string>, onProgress?: function(ProgressEvent): void}} [options]
 * @returns {Promise<XMLHttpRequest>}
 */
function sendUpload(method, url, body, {headers = {}, onProgress} = {}) {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open(method, url);
        for (const [name, value] of Object.entries(headers)) {
            xhr.setRequestHeader(name, value);
        }

        if (onProgress) {
            xhr.upload.onprogress = (evt) => {
                if (evt.lengthComputable) onProgress(evt);
            };
        }

        xhr.onload = () => resolve(xhr);
        xhr.onerror = () => reject(new Error('Network error during upload'));
        xhr.ontimeout = () => reject(new Error('Network timeout during upload'));
        xhr.onabort = () => reject(new Error('Upload aborted'));
        xhr.send(body);
    });
}

// Progress callback for an upload that is one request: the bytes sent, and the mean speed
// since the upload started.
function singleUploadProgress(filename) {
    const uploadStartTime = Date.now();
    return (evt) => {
        const elapsedSeconds = (Date.now() - uploadStartTime) / 1000;
        const speedMbps = elapsedSeconds > 0 ? (evt.loaded * 8 / 1000000) / elapsedSeconds : 0;
        updateUploadProgress(filename, evt.loaded, evt.total, speedMbps);
    };
}

export class CRehoster {

    constructor() {
        // this.rehostedFiles = [];
        this.rehostPromises = [];
    }

    /**
     * Starts a multipart upload session on the server and retrieves presigned part URLs.
     *
     * Response may include:
     * - `exists=true` when the target object already exists
     * - `objectRef` (preferred stable identifier) and/or `objectUrl` (legacy)
     *
     * @param {string} filename
     * @param {string|undefined} version
     * @param {number} totalParts
     * @param {string|null|undefined} contentHash
     * @returns {Promise<object>}
     */
    async initiateMultipartUpload(filename, version, totalParts, contentHash, fileSize) {
        const serverURL = SITREC_SERVER + 'rehost.php?action=initiateMultipart&unique=' + Date.now();

        const requestData = {
            filename: filename,
            parts: totalParts,
            fileSize: fileSize
        };
        if (version !== undefined) {
            requestData.version = version;
        }
        if (contentHash) {
            requestData.contentHash = contentHash;
        }

        const response = await fetch(withTestUser(serverURL), {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(requestData),
            cache: 'no-store'
        });

        if (!response.ok) {
            throw new Error('Failed to initiate multipart upload: ' + response.status);
        }

        return await response.json();
    }

    /**
     * Completes a multipart upload using uploaded part ETags.
     *
     * Server response includes the final object location and may include both:
     * - `objectRef` (stable, host-agnostic)
     * - `objectUrl` (legacy direct URL)
     *
     * @param {string} filename
     * @param {string|undefined} version
     * @param {string} uploadId
     * @param {Array<{ETag: string, PartNumber: number}>} parts
     * @returns {Promise<object>}
     */
    async completeMultipartUpload(filename, version, uploadId, parts) {
        const serverURL = SITREC_SERVER + 'rehost.php?action=completeMultipart&unique=' + Date.now();
        
        const requestData = {
            filename: filename,
            uploadId: uploadId,
            parts: parts
        };
        if (version !== undefined) {
            requestData.version = version;
        }

        const response = await fetch(withTestUser(serverURL), {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(requestData),
            cache: 'no-store'
        });

        if (!response.ok) {
            throw new Error('Failed to complete multipart upload: ' + response.status);
        }

        return await response.json();
    }

    // Function to promise to rehostFile the file from the client to the server
    //
    /**
     * Uploads content and returns a stable reference string for storage in sitch data.
     *
     * In S3/presigned mode this prefers `objectRef` from the backend and falls back to `objectUrl`
     * for compatibility. Returned value is URL-escaped for safe embedding in JSON/URLs.
     *
     * @param {string} filename
     * @param {ArrayBuffer|string|TypedArray} data
     * @param {string|undefined} version
     * @param {{skipHash?: boolean}} [options]
     * @returns {Promise<string>} Stable object reference or URL.
     */
    async rehostFilePromise(filename, data, version, {skipHash = false} = {}) {
        assert(filename !== undefined, "rehostFile needs a filename")

        if (getEnvBool("SAVE_TO_S3", process.env.SAVE_TO_S3) && getEnvBool("USE_S3_PRESIGNED_URLS", process.env.USE_S3_PRESIGNED_URLS)) {
            const MULTIPART_THRESHOLD = getEnvNumber("S3_MULTIPART_THRESHOLD_MB", process.env.S3_MULTIPART_THRESHOLD_MB, 100) * 1024 * 1024;
            const CHUNK_SIZE = getEnvNumber("S3_CHUNK_SIZE_MB", process.env.S3_CHUNK_SIZE_MB, 16) * 1024 * 1024;
            const PARALLEL_UPLOADS = getEnvNumber("S3_PARALLEL_UPLOADS", process.env.S3_PARALLEL_UPLOADS, 8);

            if (data.byteLength > MULTIPART_THRESHOLD) {
                console.log('[Multipart Upload] Starting upload');
                
                initUploadProgress(filename, data.byteLength);
                
                try {
                    const contentHash = await computeContentHash(data);
                    const uploadStartTime = Date.now();
                    const totalParts = Math.ceil(data.byteLength / CHUNK_SIZE);
                    console.log(`[Multipart Upload] File will be split into ${totalParts} parts of ~${CHUNK_SIZE / 1024 / 1024}MB each, ${PARALLEL_UPLOADS} concurrent uploads`);

                    const initResult = await this.initiateMultipartUpload(filename, version, totalParts, contentHash, data.byteLength);
                    
                    if (initResult.exists) {
                        const existingRef = (initResult.objectRef || initResult.objectUrl).replace(/ /g, "%20");
                        console.log('File already exists in storage');
                        return existingRef;
                    }
                    
                    const { uploadId, uploadUrls } = initResult;
                    console.log('[Multipart Upload] Initiated');

                    const uploadedBytesPerPart = new Array(totalParts).fill(0);
                    const updateProgress = () => {
                        const totalUploaded = uploadedBytesPerPart.reduce((sum, bytes) => sum + bytes, 0);
                        const elapsedSeconds = (Date.now() - uploadStartTime) / 1000;
                        const speedMbps = elapsedSeconds > 0 ? (totalUploaded * 8 / 1000000) / elapsedSeconds : 0;
                        updateUploadProgress(filename, totalUploaded, data.byteLength, speedMbps);
                    };

                    const uploadPart = async (i) => {
                        const start = i * CHUNK_SIZE;
                        const end = Math.min(start + CHUNK_SIZE, data.byteLength);
                        const chunk = data.slice(start, end);
                        
                        console.log(`[Multipart Upload] Starting part ${i + 1}/${totalParts} (${(chunk.byteLength / 1024 / 1024).toFixed(2)} MB)`);
                        
                        let lastLoggedPercent = -1;
                        let hasLoggedAny = false;

                        const xhr = await sendUpload('PUT', uploadUrls[i], chunk, {
                            onProgress: (evt) => {
                                uploadedBytesPerPart[i] = evt.loaded;
                                updateProgress();

                                const percentComplete = Math.floor(evt.loaded / evt.total * 100);
                                if (!hasLoggedAny || (percentComplete !== lastLoggedPercent && percentComplete % 5 === 0)) {
                                    console.log(`  Part ${i + 1}/${totalParts}: ${percentComplete}%`);
                                    lastLoggedPercent = percentComplete;
                                    hasLoggedAny = true;
                                }
                            },
                        });

                        if (xhr.status !== 200) {
                            throw new Error(`Upload failed with status ${xhr.status}`);
                        }
                        const etag = xhr.getResponseHeader('ETag');
                        if (!etag) {
                            throw new Error('No ETag in response');
                        }

                        uploadedBytesPerPart[i] = chunk.byteLength;
                        updateProgress();
                        console.log(`[Multipart Upload] Part ${i + 1}/${totalParts} completed (ETag: ${etag.substring(1, 9)}...)`);
                        return {
                            ETag: etag.replace(/"/g, ''),
                            PartNumber: i + 1
                        };
                    };

                    const uploadQueue = [];
                    for (let i = 0; i < totalParts; i++) {
                        uploadQueue.push(i);
                    }
                    
                    const uploadedParts = [];
                    const activeUploads = new Set();
                    
                    const processQueue = async () => {
                        while (uploadQueue.length > 0 || activeUploads.size > 0) {
                            while (activeUploads.size < PARALLEL_UPLOADS && uploadQueue.length > 0) {
                                const partIndex = uploadQueue.shift();
                                const uploadPromise = uploadPart(partIndex).then(result => {
                                    activeUploads.delete(uploadPromise);
                                    uploadedParts.push(result);
                                    return result;
                                }).catch(error => {
                                    activeUploads.delete(uploadPromise);
                                    throw error;
                                });
                                activeUploads.add(uploadPromise);
                            }
                            
                            if (activeUploads.size > 0) {
                                await Promise.race(activeUploads);
                            }
                        }
                    };
                    
                    await processQueue();
                    uploadedParts.sort((a, b) => a.PartNumber - b.PartNumber);

                    console.log(`[Multipart Upload] All parts uploaded, completing multipart upload...`);
                    const result = await this.completeMultipartUpload(filename, version, uploadId, uploadedParts);

                    const resultUrl = (result.objectRef || result.objectUrl).replace(/ /g, "%20");
                    
                    console.log('[Multipart Upload] Upload completed');

                    return resultUrl;
                } catch (error) {
                    console.error('[Multipart Upload] Upload failed');
                    showError('Error uploading large file to S3:', error);
                    throw new Error("S3 multipart upload problem: " + error.message);
                }
            }

            initUploadProgress(filename, data.byteLength);

            try {
                const contentHash = skipHash ? null : await computeContentHash(data);
                let requestData = {
                    filename: filename,
                    fileSize: data.byteLength,
                };
                if (contentHash) {
                    requestData.contentHash = contentHash;
                }
                if (version !== undefined) {
                    requestData.version = version;
                }

                const serverURL = SITREC_SERVER + 'rehost.php?action=getPresignedUrl&unique=' + Date.now();

                let response = await fetch(withTestUser(serverURL), {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify(requestData),
                    cache: 'no-store'
                });

                if (!response.ok) {
                    throw new Error('Server responded with ' + response.status);
                }

                let presignedData = await response.json();
                
                if (presignedData.exists) {
                    const existingRef = (presignedData.objectRef || presignedData.objectUrl).replace(/ /g, "%20");
                    console.log('File already exists in storage');
                    return existingRef;
                }
                
                const { presignedUrl } = presignedData;

                const xhr = await sendUpload('PUT', presignedUrl, data, {
                    headers: {'Content-Type': 'application/octet-stream'},
                    onProgress: singleUploadProgress(filename),
                });
                if (xhr.status !== 200) {
                    throw new Error(`S3 upload failed with ${xhr.status}`);
                }

                console.log('File uploaded to storage');

                const resultUrl = (presignedData.objectRef || presignedData.objectUrl).replace(/ /g, "%20");


                return resultUrl;
            } catch (error) {
                showError(`Error uploading file ${filename} to S3:`, error);
                throw new Error("S3 upload problem, maybe not logged in?");
            }
        } else {

            initUploadProgress(filename, data.byteLength);

            try {
                let formData = new FormData();
                formData.append('fileContent', new Blob([data]));
                formData.append('filename', filename);
                if (version !== undefined) {
                    formData.append('version', version);
                }

                const serverURL = SITREC_SERVER + 'rehost.php?unique=' + Date.now();

                const xhr = await sendUpload('POST', serverURL, formData, {
                    onProgress: singleUploadProgress(filename),
                });
                if (xhr.status !== 200) {
                    throw new Error(`Server responded with ${xhr.status}`);
                }
                const resultUrl = xhr.responseText;

                console.log('File uploaded');

                const escapedUrl = resultUrl.replace(/ /g, "%20");


                return escapedUrl;
            } catch (error) {
                showError('Error uploading file:', error);

                throw new Error("Upload problem, maybe not logged in?");
            }

        }

    }

    async deleteFilePromise(filename) {
        let formData = new FormData();
        formData.append('filename', filename);
        formData.append('delete', 'true');
        const serverURL = SITREC_SERVER +'rehost.php?unique=' + Date.now();
        console.log("Deleting file");
        let response = await fetch(withTestUser(serverURL), {
            method: 'POST',
            body: formData,  // Send FormData with file and filename
            cache: 'no-store'  // Ensure we never cache POST responses
        });
        if (!response.ok) {
            throw new Error('Server responded with ' + response.status);
        }
        return response;
    }


    rehostFile(filename, data, version, options) {

        // A string (the sitch text) has no byteLength. Change it to its UTF-8 bytes, which are
        // what goes to the server in each case. The size limit, the size sent to the server
        // and the progress display then all use the real size, not undefined ("NaN MB").
        if (typeof data === 'string') {
            data = new TextEncoder().encode(data);
        }

        // Use server-provided limit if available (accounts for admin status server-side),
        // otherwise fall back to env vars with client-side admin check.
        let limit;
        if (Globals.userData?.maxFileSizeMB) {
            limit = Globals.userData.maxFileSizeMB;
        } else {
            limit = getEnvNumber("MAX_FILE_SIZE_MB", process.env.MAX_FILE_SIZE_MB, 99);
            if (isAdmin()) {
                const adminLimit = getEnvNumber("ADMIN_MAX_FILE_SIZE_MB", process.env.ADMIN_MAX_FILE_SIZE_MB, 0);
                if (adminLimit > 0) {
                    limit = adminLimit;
                }
            }
        }

        if (data.byteLength > limit * 1024 * 1024) {
            console.warn("File exceeds the upload size limit");
            showError("File is too big to rehost: " + filename + " size: " + data.byteLength + " bytes. Please use a smaller file. Limit = " + limit + " MB");
            return Promise.reject(new Error("File is too big to rehost: " + filename + " size: " + data.byteLength + " bytes. Please use a smaller file."));
        }

        // make surethe filename does not end with a space or a dot
        while (filename.endsWith(" ") || filename.endsWith(".")) {
            assert(0, "Filename should not end with a space or a dot: " + filename);
            console.warn("Removing trailing spaces or dots from the upload name");
            filename = filename.trim().replace(/\.$/, "");
        }

        var promise = this.rehostFilePromise(filename, data, version, options)
        this.rehostPromises.push(promise);
        return promise;
    }


    waitForAllRehosts() {
        return Promise.all(this.rehostPromises).then(() => {
            console.log("All files have been successfully rehosted.");
            // delete the promises
            this.rehostPromises = [];
            // Perform any action after all files are uploaded
        }).catch(error => {
            showError("An error occurred during file upload for rehost: ", error);
            // Handle errors here
        });
    }
}

// export const Rehoster = new CRehoster();
