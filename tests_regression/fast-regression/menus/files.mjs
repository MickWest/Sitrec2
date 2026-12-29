export async function files(h) {
    const clock = NodeMan.get('dateTimeStart');
    // FileSaver dispatches a click on a detached anchor. Capture that specific
    // event at the download boundary and parse the actual generated Blob.
    async function download(property, extension) {
        const source = h.find('file', c => c.property === property);
        const original = HTMLAnchorElement.prototype.dispatchEvent;
        let output;
        HTMLAnchorElement.prototype.dispatchEvent = function (event) {
            if (event.type === 'click' && this.download && this.protocol === 'blob:') {
                output = {name:this.download, url:this.href};
                return false;
            }
            return original.call(this, event);
        };
        try {
            h.click(source);
            await h.until(() => output, 'Missing ' + extension + ' download');
            h.assert(output.name.endsWith('.' + extension), 'Unexpected file extension');
            const text = await (await fetch(output.url)).text();
            h.assert(text.length > 0 && !text.includes('NaN'), 'Invalid export values');
            return text;
        } finally {
            delete HTMLAnchorElement.prototype.dispatchEvent;
            if (output) URL.revokeObjectURL(output.url);
        }
    }
    const csv = async property => (await download(property, 'csv')).trim().split(/\r?\n/);
    await h.test('export-los', async () => {
        const [header,...rows] = await csv('exportLOSCSV');
        h.assert(header.includes('LOSUnitVectorX') && rows.length === Sit.bFrame - Sit.aFrame + 1,
            'LOS export does not match the selected range');
        h.assert(rows.every(row => Math.abs(Math.hypot(...row.split(',').slice(4,7).map(Number)) - 1) < 1e-5),
            'LOS direction is not a unit vector');
    });
    await h.test('export-misb', async () => {
        const [header,...rows] = await csv('exportMISBCompliantCSV');
        h.assert(header.startsWith('UnixTimeStamp,SensorLatitude,SensorLongitude'), 'Wrong sensor fields');
        h.assert(rows.length === Sit.frames, 'Missing sensor frames');
    });
    await h.test('export-traverse-csv', async () => {
        const [header,...rows] = await csv('exportTrackCSV');
        h.assert(header === 'Frame,Time,Lat,Lon,Alt(m)' && rows.length === Sit.frames, 'Wrong track shape');
        h.assert(rows.every((row,i) => {
            const [index,time,lat,lon,alt] = row.split(',');
            return +index === i && +time === clock.frameToMS(i) && lat && lon && alt &&
                Math.abs(+lat) <= 90 && Math.abs(+lon) <= 180 && Number.isFinite(+alt);
        }), 'Invalid track times or coordinates');
    });
    await h.test('export-traverse-kml', async () => {
        const xml = await download('exportTrackKML','kml');
        const doc = new DOMParser().parseFromString(xml,'application/xml');
        const times = doc.getElementsByTagName('when');
        h.assert(!doc.querySelector('parsererror') && doc.querySelector('Document > Placemark > name')?.textContent,
            'Missing KML track name');
        h.assert(times.length === Sit.frames && doc.getElementsByTagNameNS('*','coord').length === times.length,
            'Missing KML points');
        h.assert(Date.parse(times[0].textContent) === clock.frameToMS(0), 'KML start time differs');
    });
    await h.test('export-earth-studio', async () => {
        const project = JSON.parse(await download('exportESP','esp'));
        h.assert(project.playbackManager.range.start === 0 && project.playbackManager.range.end > 0,
            'Missing project time range');
    });

    // Chapter operations are confined to this unsaved custom scene.
    const folder = 'Sitch Chapters';
    const command = name => h.click(h.get('file',folder,name));
    const select = title => h.click(h.get('file',folder,'Chapters',title));
    const dialog = title => h.until(() => document.querySelector('body > div > div[aria-label="' + title + '"]'), title);
    const accept = (modal, label) => {
        const button = [...modal.querySelectorAll('button')].find(el => el.textContent === label);
        h.assert(!!button, 'Missing ' + label);
        button.click();
    };
    await h.test('file-chapters', async () => {
        const owner = CustomManager;
        h.assert(owner.subSitches.length === 1 && owner.currentSubIndex === 0, 'Expected one chapter');
        const frame = h.get('time','Frame in Video'), original = frame.getValue();
        command('Add chapter');
        h.assert(owner.subSitches.length === 2 && owner.currentSubIndex === 1, 'Failed to add chapter');
        command('Rename chapter');
        const modal = await dialog('Rename chapter');
        modal.querySelector('input').value = 'Second view';
        accept(modal, 'OK');
        await h.until(() => !owner.chapterBusy && owner.subSitches[1].name === 'Second view', 'Rename chapter');
        h.set(frame, 47);
        select('Chapter 1');
        await h.until(() => owner.currentSubIndex === 0 && par.frame === original, 'First chapter time');
        select('Second view');
        await h.until(() => owner.currentSubIndex === 1 && par.frame === 47, 'Second chapter time');
        command('Delete chapter');
        accept(await dialog('Delete chapter'), 'Yes');
        await h.until(() => !owner.chapterBusy && owner.subSitches.length === 1, 'Remove second chapter');
        h.assert(owner.currentSubIndex === 0 && par.frame === original, 'Missing original chapter');
    });
}
