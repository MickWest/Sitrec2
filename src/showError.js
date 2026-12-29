import {Globals} from "./Globals";
import {par} from "./par";
import {captureModalKeyboard} from "./ModalKeyboard";

/**
 * Show a copyable error dialog to the user.
 *
 * @param {string} message - Error message. NOTE: the second parameter is an Error
 *        OBJECT, not more message text - only its .stack is appended. Passing a
 *        plain string there drops it silently and yields a blank dialog, so
 *        concatenate extra text into `message` instead.
 * @param {Error} [error] - The Error whose stack to append
 * @param {string} [localDetail] - Extra text for the dialog only. Keep it out of logs and agent replies.
 * @returns {boolean} true if a dialog was put on screen, false if the text was
 *        routed to waiting AI agent calls instead (see Globals.errorDialogSinks).
 */
export function showError(message, error=null, localDetail="") {

    // if message is an error object, extract its message,
    // otherwise use it as-is
    if (typeof message === 'object' && message !== null) {
        error = message;
        message = message.message || JSON.stringify(message);
    }

    // An AI agent is driving - the in-app chatbot, or an external agent over the
    // SitrecBridge MCP extension. A modal is the wrong place for the text: the agent
    // cannot read it, and the user did not ask for this call and cannot act on it.
    // Hand it to the waiting caller (CSitrecAPI.handleAPICall) so it goes back to the
    // agent as data it can correct against, and let the agent retry properly.
    // Which call gets the text. errorDialogTarget is set only while one handler's
    // synchronous body runs, so when it is set the answer is exact - that covers almost
    // every handler, none of which awaits. Otherwise a single in-flight call is still
    // unambiguous. With several and no target we cannot tell, so no one is told: giving
    // every caller a failure that probably belongs to another would have them act on it,
    // and each call's own `error` field is correctly attributed regardless. The dialog
    // stays suppressed either way, and the text is always on the console.
    if (Globals.errorDialogSinks?.size > 0) {
        const sinks = Globals.errorDialogSinks;
        const target = Globals.errorDialogTarget
            ?? (sinks.size === 1 ? sinks.values().next().value : null);
        if (target) target.push(error?.stack ? message + '\n' + error.stack : message);
        console.error("showError (returned to agent): " + message);
        return false;
    }

    if (Globals.validationMode) {
        console.error("showError (suppressed dialog): " + message);
        // Reported as shown so showErrorOnce still fires only once per validation run.
        return true;
    }

    const title = "Error"

    message += '\n\n';
    // add stack trace if available
    if (error && error.stack) {
        message += error.stack + '\n';
    }

    // Create modal overlay
    const overlay = document.createElement('div');
    overlay.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background: rgba(0, 0, 0, 0.5);
        z-index: 10000;
        display: flex;
        align-items: center;
        justify-content: center;
    `;

    // Create modal dialog
    const modal = document.createElement('div');
    modal.style.cssText = `
        background: white;
        border-radius: 8px;
        padding: 20px;
        width: clamp(min(96vw, 480px), 60vw, 96vw); box-sizing: border-box; overflow-wrap: anywhere;
        max-width: 1200px;
        max-height: min(440px, 94vh); overflow: auto;
        box-shadow: 0 4px 20px rgba(0, 0, 0, 0.3);
        font-family: Arial, sans-serif;
    `;

    // Create title
    const titleElement = document.createElement('h3');
    titleElement.textContent = title;
    titleElement.style.cssText = `
        margin: 0 0 15px 0;
        color: #d32f2f;
        font-size: 18px;
    `;

    // Create textarea for error message
    const textarea = document.createElement('textarea');
    textarea.value = localDetail ? message + localDetail : message;
    textarea.readOnly = true;
    textarea.style.cssText = `
        width: 100%;
        height: min(200px, 46vh);
        border: 1px solid #ccc;
        border-radius: 4px;
        padding: 10px;
        font-family: monospace;
        font-size: 12px;
        resize: both;
        box-sizing: border-box;
    `;

    // Create button container
    const buttonContainer = document.createElement('div');
    buttonContainer.style.cssText = `
        display: flex;
        gap: 10px;
        flex-wrap: wrap; justify-content: flex-end;
        margin-top: 15px;
    `;

    // Create copy button
    const copyButton = document.createElement('button');
    copyButton.textContent = 'Copy Error';
    copyButton.style.cssText = `
        background: #1976d2;
        color: white;
        border: none;
        padding: 8px 16px;
        border-radius: 4px;
        cursor: pointer;
        font-size: 14px;
    `;

    copyButton.onclick = async () => {
        try {
            await navigator.clipboard.writeText(textarea.value);
            copyButton.textContent = 'Copied!';
            setTimeout(() => {
                copyButton.textContent = 'Copy Error';
            }, 2000);
        } catch (err) {
            // Fallback for older browsers
            textarea.select();
            document.execCommand('copy');
            copyButton.textContent = 'Copied!';
            setTimeout(() => {
                copyButton.textContent = 'Copy Error';
            }, 2000);
        }
    };

    // Create close button
    const closeButton = document.createElement('button');
    closeButton.textContent = 'Close';
    closeButton.style.cssText = `
        background: #757575;
        color: white;
        border: none;
        padding: 8px 16px;
        border-radius: 4px;
        cursor: pointer;
        font-size: 14px;
    `;

    let releaseKeyboard;
    closeButton.onclick = () => {
        overlay.remove();
        releaseKeyboard?.();
    };

    // Assemble the modal
    buttonContainer.appendChild(copyButton);
    buttonContainer.appendChild(closeButton);
    modal.appendChild(titleElement);
    modal.appendChild(textarea);
    modal.appendChild(buttonContainer);
    overlay.appendChild(modal);

    // Add to document
    document.body.appendChild(overlay);
    modal.setAttribute('aria-label', title);
    releaseKeyboard = captureModalKeyboard(modal, {initialFocus: closeButton, onCancel: () => closeButton.click()});

    console.error(localDetail ? message.trimEnd() : message);
    return true;
}

/**
 * Build the shared dark-backdrop modal shell used by all custom dialogs
 * (showConfirm, showChoice). Keeps the overlay/modal/title boilerplate in one
 * place so the individual dialogs stay DRY.
 * @param {string} title
 * @param {string} [message] - Optional body text (newlines preserved)
 * @returns {{overlay:HTMLElement, modal:HTMLElement}}
 */
function buildModalShell(title, message) {
    const overlay = document.createElement('div');
    overlay.style.cssText = `
        position: fixed; top: 0; left: 0; width: 100%; height: 100%;
        background: rgba(0, 0, 0, 0.5); z-index: 10000;
        display: flex; align-items: center; justify-content: center;
    `;

    const modal = document.createElement('div');
    modal.setAttribute('aria-label', title || 'Dialog');
    // A long list of options (a choice between many saved versions) scrolls in the modal.
    modal.style.cssText = `
        background: white; border-radius: 8px; padding: 20px;
        width: clamp(min(96vw, 480px), 60vw, 96vw); box-sizing: border-box; overflow-wrap: anywhere; max-width: 480px; max-height: 85vh; overflow-y: auto;
        box-shadow: 0 4px 20px rgba(0, 0, 0, 0.3);
        font-family: Arial, sans-serif;
    `;

    if (title) {
        const titleElement = document.createElement('h3');
        titleElement.textContent = title;
        titleElement.style.cssText = `margin: 0 0 12px 0; color: #1976d2; font-size: 18px;`;
        modal.appendChild(titleElement);
    }

    if (message) {
        const messageElement = document.createElement('div');
        messageElement.textContent = message;
        messageElement.style.cssText = `
            white-space: pre-wrap; word-break: break-word; color: #222;
            font-size: 14px; line-height: 1.5; max-height: 300px; overflow-y: auto;
            margin-bottom: 16px;
        `;
        modal.appendChild(messageElement);
    }

    overlay.appendChild(modal);
    return {overlay, modal};
}

/**
 * Show a styled multi-choice dialog with optional per-option explanations.
 * This is the shared primitive behind all custom button dialogs — a promise-based
 * replacement for the native blocking confirm()/prompt() (which freeze the main
 * thread and stall automation). Buttons are stacked vertically, each showing a
 * bold label and an optional description line.
 *
 * Resolves to the chosen option's `value`. Escape, a backdrop click, or the
 * option flagged `cancel:true` resolve to the cancel option's value (or
 * `cancelValue` if none is flagged). The primary option is focused initially;
 * arrow keys and Tab change focus, and Enter activates the focused option.
 *
 * @param {string} message - Body text (newlines preserved)
 * @param {object} opts
 * @param {string} [opts.title="Choose"]
 * @param {Array<{label:string, value:*, description?:string, color?:string, primary?:boolean, cancel?:boolean, disabled?:boolean}>} opts.options
 *        An option with `disabled:true` is shown grayed out and cannot be chosen: the message says why.
 * @param {*} [opts.cancelValue=null] - Value resolved on dismissal when no option is flagged cancel
 * @param {string|null} [opts.typeToConfirm=null] - A word the user must type, exactly, before any
 *        option except the cancel one can be chosen (Enter included)
 * @returns {Promise<*>}
 */
export function showChoice(message, {title = "Choose", options = [], cancelValue = null, typeToConfirm = null} = {}) {
    return new Promise((resolve) => {
        const cancelOption = options.find(o => o.cancel);
        const dismissValue = cancelOption ? cancelOption.value : cancelValue;

        // In validation/regression runs there is no user to click; resolve to the
        // dismiss value so we never block or mutate state behind the harness's back.
        if (Globals.validationMode) {
            console.log("showChoice (suppressed dialog): " + message);
            resolve(dismissValue);
            return;
        }

        const {overlay, modal} = buildModalShell(title, message);

        // A word the user has to type before anything but the cancel option can be
        // chosen. For an action that cannot be undone and sits one click from the
        // harmless buttons (Flush Cache deletes hours of fitting), a second button
        // is not a check; typing the word is. Exact, including case.
        const gated = [];
        let armed = !typeToConfirm;
        const setArmed = (on) => {
            armed = on;
            for (const b of gated) {
                b.disabled = !on;
                b.style.opacity = on ? '1' : '0.45';
                b.style.cursor = on ? 'pointer' : 'not-allowed';
            }
        };
        let input = null;
        if (typeToConfirm) {
            input = document.createElement('input');
            input.type = 'text';
            input.autocomplete = 'off';
            input.spellcheck = false;
            input.placeholder = `Type ${typeToConfirm} to continue`;
            input.setAttribute('aria-label', input.placeholder);
            input.style.cssText = `
                width: 100%; box-sizing: border-box; padding: 8px 10px; margin: 4px 0 12px;
                font-family: inherit; font-size: 14px; border: 1px solid #ccc; border-radius: 4px;
            `;
            input.addEventListener('input', () => setArmed(input.value.trim() === typeToConfirm));
            modal.appendChild(input);
        }

        let releaseKeyboard;
        const cleanup = (result) => {
            if (overlay.parentNode) document.body.removeChild(overlay);
            releaseKeyboard?.();
            resolve(result);
        };

        const primaryOption = options.find(o => o.primary && !o.disabled) || options.find(o => !o.disabled);
        // Backdrop (outside the modal) click dismisses.
        overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) cleanup(dismissValue); });

        let primaryButton = null;
        for (const opt of options) {
            const btn = document.createElement('button');
            btn.style.cssText = `
                display: block; width: 100%; text-align: left; box-sizing: border-box;
                padding: 10px 14px; margin: 6px 0; border: none; border-radius: 4px;
                cursor: pointer; font-family: inherit; color: white;
                background: ${opt.color || (opt.cancel ? '#757575' : '#1976d2')};
            `;
            const label = document.createElement('div');
            label.textContent = opt.label;
            label.style.cssText = `font-size: 14px; font-weight: bold;`;
            btn.appendChild(label);
            if (opt.description) {
                const desc = document.createElement('div');
                desc.textContent = opt.description;
                desc.style.cssText = `font-size: 12px; opacity: 0.85; margin-top: 3px; font-weight: normal;`;
                btn.appendChild(desc);
            }
            if (opt.disabled) {
                btn.disabled = true;
                btn.style.opacity = '0.45';
                btn.style.cursor = 'not-allowed';
            } else {
                btn.onclick = () => { if (armed || opt.cancel) cleanup(opt.value); };
                if (typeToConfirm && !opt.cancel) gated.push(btn);
            }
            modal.appendChild(btn);
            if (opt === primaryOption) primaryButton = btn;
        }
        if (typeToConfirm) setArmed(false);

        document.body.appendChild(overlay);
        releaseKeyboard = captureModalKeyboard(modal, {
            initialFocus: input || primaryButton,
            onCancel: () => cleanup(dismissValue),
            onConfirm: () => primaryButton?.click(),
        });
    });
}

/**
 * Show a styled Yes/No confirmation dialog. Returns a Promise that resolves to
 * true (Yes) or false (No). Promise-based replacement for the native blocking
 * confirm(); implemented on top of showChoice so all dialogs share one code path.
 * @param {string} message - The question/body text (newlines preserved)
 * @param {object} [opts]
 * @param {string} [opts.title="Confirm"]
 * @param {string} [opts.yesLabel="Yes"]
 * @param {string} [opts.noLabel="No"]
 * @param {string|null} [opts.typeToConfirm=null] - A word to type before Yes can be chosen (see showChoice)
 * @returns {Promise<boolean>}
 */
export function showConfirm(message, {title = "Confirm", yesLabel = "Yes", noLabel = "No", typeToConfirm = null} = {}) {
    return showChoice(message, {
        title,
        cancelValue: false,
        typeToConfirm,
        options: [
            {label: yesLabel, value: true, primary: true, color: "#1976d2"},
            {label: noLabel, value: false, cancel: true, color: "#757575"},
        ],
    });
}

/**
 * Show a styled single-line input prompt. Promise-based replacement for the native
 * blocking prompt() (which freezes the main thread and stalls automation). Resolves to
 * the entered string on OK/Enter, or null on Cancel/Escape/backdrop-click. The input is
 * a real <input>. Keyboard input stays within the dialog, including while a button
 * has focus; Tab and cursor keys move between fields and buttons.
 * @param {string} message - Body/label text
 * @param {object} [opts]
 * @param {string} [opts.title="Enter Value"]
 * @param {string} [opts.defaultValue=""]
 * @param {string} [opts.okLabel="OK"]
 * @param {string} [opts.cancelLabel="Cancel"]
 * @param {string} [opts.inputType="text"] - HTML input type (e.g. "text", "number")
 * @returns {Promise<string|null>}
 */
// True while a text-entry modal (showPrompt or showTextEditor) is on screen.
let textEntryIsOpen = false;

// ONE AT A TIME, for the text-entry modals. Native prompt() froze the page, so a
// second activation while one was up (an impatient double-click on a menu item) was
// swallowed by the blocked thread. An in-page modal does not freeze anything: without
// this guard a second modal stacks on the first, and submitting both runs the
// caller's action twice — two objects from one Add Object double-click. The extra
// request resolves as cancelled, so callers already handling a null (they all do)
// treat it as the no-op it used to be. Returns true if this modal may open; its
// cleanup must then call endTextEntry().
function beginTextEntry(caller, message) {
    if (textEntryIsOpen) {
        console.log(`${caller}: a dialog is already open, ignoring: ${message}`);
        return false;
    }
    textEntryIsOpen = true;
    return true;
}

function endTextEntry() {
    textEntryIsOpen = false;
}

// A button for the row at the bottom of a text-entry modal.
function makeModalButton(label, color, onClick) {
    const button = document.createElement('button');
    button.textContent = label;
    button.style.cssText = `padding: 8px 16px; border: none; border-radius: 4px; cursor: pointer;
        color: white; font-weight: bold; font-family: inherit; background: ${color};`;
    button.onclick = onClick;
    return button;
}

export function showPrompt(message, {title = "Enter Value", defaultValue = "", okLabel = "OK", cancelLabel = "Cancel", inputType = "text"} = {}) {
    return new Promise((resolve) => {
        // No user to type in validation/regression runs — resolve to null (cancelled).
        if (Globals.validationMode) {
            console.log("showPrompt (suppressed dialog): " + message);
            resolve(null);
            return;
        }

        // Two properties below are restored from the native prompt() this replaces.
        // Native prompt() froze the entire page; callers were written against that and
        // silently depend on it. Being a normal in-page modal, this one does not — so
        // both are re-established explicitly.

        // 1. ONE AT A TIME (see beginTextEntry).
        if (!beginTextEntry("showPrompt", message)) {
            resolve(null);
            return;
        }

        // 2. PLAYBACK HOLDS. Callers read frame-dependent state around the prompt —
        // CNodeAnnotateOverlay stamps a stroke with the frame clicked, CTextExtraction
        // pulls the video image at par.frame, createObjectFromInput starts a track at
        // par.frame. A running video used to be unable to advance past them. Now it can,
        // and the results are wrong in ways that look like nothing happened: a faded-out
        // annotation (getStrokeOpacity is 0 once age >= fadeFrames), a character template
        // learned from the wrong frame. Holding playback for the modal's lifetime
        // restores the guarantee for every caller at once.
        // pausedLock is respected by the setter, so an analysis holding the frame
        // counter keeps it.
        const wasPaused = par.paused;
        par.paused = true;

        const {overlay, modal} = buildModalShell(title, message);

        const input = document.createElement('input');
        input.type = inputType;
        input.value = defaultValue;
        input.style.cssText = `
            width: 100%; box-sizing: border-box; padding: 8px 10px; margin-bottom: 14px;
            font-family: inherit; font-size: 14px; border: 1px solid #ccc; border-radius: 4px;
        `;
        modal.appendChild(input);

        // Single exit path, so the open flag and the playback state are always
        // restored — including on backdrop click and Escape.
        let releaseKeyboard;
        const cleanup = (result) => {
            endTextEntry();
            par.paused = wasPaused;
            if (overlay.parentNode) document.body.removeChild(overlay);
            releaseKeyboard?.();
            resolve(result);
        };

        const btnRow = document.createElement('div');
        btnRow.style.cssText = `display: flex; gap: 8px; flex-wrap: wrap; justify-content: flex-end;`;
        btnRow.appendChild(makeModalButton(cancelLabel, '#757575', () => cleanup(null)));
        btnRow.appendChild(makeModalButton(okLabel, '#1976d2', () => cleanup(input.value)));
        modal.appendChild(btnRow);

        // Backdrop click dismisses.
        overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) cleanup(null); });

        document.body.appendChild(overlay);
        releaseKeyboard = captureModalKeyboard(modal, {
            initialFocus: input,
            onCancel: () => cleanup(null),
            onConfirm: () => cleanup(input.value),
        });
        input.select();
    });
}

/**
 * Show a styled editor for a block of text: the multi-line counterpart of showPrompt.
 * Resolves to {text, action} when one of the buttons is chosen, or to null on
 * Cancel/Escape, or on a backdrop click while the text is unchanged. A backdrop click
 * does not discard edits. Enter makes a new line, as in any text area. Like showPrompt,
 * it opens only when no other text-entry modal is open; otherwise it resolves to null.
 * @param {string} message - Body text above the editor
 * @param {object} [opts]
 * @param {string} [opts.title="Edit Text"]
 * @param {string} [opts.defaultValue=""]
 * @param {number} [opts.maxLength] - Longest text the editor accepts
 * @param {string} [opts.placeholder=""]
 * @param {string} [opts.cancelLabel="Cancel"]
 * @param {Array<{label: string, action: string}>} [opts.buttons] - The buttons that
 *        accept the text, left to right (default one "OK" button with action "ok")
 * @returns {Promise<{text: string, action: string}|null>}
 */
export function showTextEditor(message, {title = "Edit Text", defaultValue = "", maxLength = undefined, placeholder = "",
    cancelLabel = "Cancel", buttons = [{label: "OK", action: "ok"}]} = {}) {
    return new Promise((resolve) => {
        // No user to type in validation/regression runs — resolve to null (cancelled).
        if (Globals.validationMode) {
            console.log("showTextEditor (suppressed dialog): " + message);
            resolve(null);
            return;
        }

        if (!beginTextEntry("showTextEditor", message)) {
            resolve(null);
            return;
        }

        const {overlay, modal} = buildModalShell(title, message);
        modal.style.maxWidth = '820px';
        modal.style.width = '80vw';

        const textArea = document.createElement('textarea');
        textArea.value = defaultValue;
        textArea.rows = 16;
        textArea.spellcheck = false;
        textArea.placeholder = placeholder;
        if (maxLength) textArea.maxLength = maxLength;
        textArea.style.cssText = `
            width: 100%; box-sizing: border-box; padding: 8px 10px; margin-bottom: 14px;
            font-family: Menlo, Consolas, monospace; font-size: 13px; line-height: 1.4;
            border: 1px solid #ccc; border-radius: 4px; resize: vertical; white-space: pre;
        `;
        modal.appendChild(textArea);

        let releaseKeyboard;
        const cleanup = (result) => {
            endTextEntry();
            if (overlay.parentNode) document.body.removeChild(overlay);
            releaseKeyboard?.();
            resolve(result);
        };

        const btnRow = document.createElement('div');
        btnRow.style.cssText = `display: flex; gap: 8px; flex-wrap: wrap; justify-content: flex-end;`;
        btnRow.appendChild(makeModalButton(cancelLabel, '#757575', () => cleanup(null)));
        for (const button of buttons) {
            btnRow.appendChild(makeModalButton(button.label, '#1976d2',
                () => cleanup({text: textArea.value, action: button.action})));
        }
        modal.appendChild(btnRow);

        // A backdrop click dismisses only while the text is unchanged, so a stray click
        // beside the editor never throws away what was typed.
        overlay.addEventListener('mousedown', (e) => {
            if (e.target === overlay && textArea.value === defaultValue) cleanup(null);
        });

        document.body.appendChild(overlay);
        releaseKeyboard = captureModalKeyboard(modal, {initialFocus: textArea, onCancel: () => cleanup(null)});
    });
}

const shownErrors = new Set();

/**
 * Show an error dialog only once per unique ID
 * @param {string} ID - Unique identifier for the error
 * @param {string} message - Error message
 */
export function showErrorOnce(ID, message, error=null) {
    if (shownErrors.has(ID)) {
        return;
    }
    // Only burn the ID if the user actually saw it. When the text was routed to an
    // AI agent instead, a later occurrence still deserves its dialog.
    if (showError(message, error)) {
        shownErrors.add(ID);
    }
}
