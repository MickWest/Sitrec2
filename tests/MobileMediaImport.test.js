/** @jest-environment jsdom */
import fs from 'node:fs';
import {parse} from '@babel/parser';
import {droppableAcceptAttribute} from '../src/DroppableTypes';

// As in CFileManagerLoadAsset.test.js, load the actual class methods without
// the application's WebGL and worker dependencies.
const source = fs.readFileSync(require.resolve('../src/CFileManager'), 'utf8');
const manager = parse(source, {sourceType: 'module'}).program.body
    .find(node => node.declaration?.id?.name === 'CFileManager').declaration;
const methods = manager.body.body
    .filter(node => ['ensureBrowseButton', 'importFile', 'importMedia', 'importFiles', 'selectAndLoadLocalFile',
        'closeFileMenuIfDropdown'].includes(node.key?.id?.name ?? node.key?.name))
    .map(node => source.slice(node.start, node.end)).join('\n');

function picker(browser) {
    const uploads = {uploadDroppedFiles: jest.fn(), uploadDroppedFile: jest.fn()};
    const menu = {close: jest.fn(), mode: 'DOCKED'};
    const Manager = new Function('DragDropHandler', 'droppableAcceptAttribute', 'Globals',
        `return class {${methods}}`)(uploads, droppableAcceptAttribute, {menuBar: {slots: [menu]}});
    const files = Object.assign(new Manager(), {sitchBrowser: browser, guiFolder: menu});
    let input;
    jest.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function () { input = this; });
    return {files, uploads, menu, get input() { return input; }};
}

afterEach(() => {
    jest.restoreAllMocks();
    document.body.replaceChildren();
});

const media = [new File(['movie'], 'IMG_1234.MOV'), new File(['photo'], 'IMG_1235.HEIC')];

test('startup media import opens synchronously and queues the whole selection', () => {
    const browser = {overlay: {}, acceptImportedFiles: jest.fn(() => true)};
    const p = picker(browser);
    p.files.importMedia();
    expect(p.input.isConnected).toBe(true);
    expect(p.input.accept).toBe('video/*,image/*');
    expect(p.input.multiple).toBe(true);
    Object.defineProperty(p.input, 'files', {value: media});
    p.input.dispatchEvent(new Event('change'));
    expect(browser.acceptImportedFiles).toHaveBeenCalledWith(media);
    expect(p.uploads.uploadDroppedFiles).not.toHaveBeenCalled();
    expect(p.menu.close).toHaveBeenCalledTimes(1);
    expect(p.input.isConnected).toBe(false);
});

test('cancel removes the picker without closing the menu or opening a sitch', () => {
    const browser = {overlay: {}, acceptImportedFiles: jest.fn()};
    const p = picker(browser);
    p.files.importMedia();
    p.input.dispatchEvent(new Event('cancel'));
    expect(p.input.isConnected).toBe(false);
    expect(browser.acceptImportedFiles).not.toHaveBeenCalled();
    expect(p.menu.close).not.toHaveBeenCalled();
});

test('general import still accepts data files and routes the batch to the open scene', () => {
    const p = picker(null);
    p.files.importFile();
    expect(p.input.accept).toContain('.kml');
    Object.defineProperty(p.input, 'files', {value: media});
    p.input.dispatchEvent(new Event('change'));
    expect(p.uploads.uploadDroppedFiles).toHaveBeenCalledWith(media);
});

test.each([true, false])('Open remains reachable after login changes (mobile %s)', isMobile => {
    const Manager = new Function('Globals', 't',
        `return class {${methods}}`)({isMobile}, key => key);
    const control = {name: jest.fn().mockReturnThis(), perm: jest.fn().mockReturnThis(), tooltip: jest.fn()};
    const guiFolder = {add: jest.fn(() => control)};
    const guiServer = {add: jest.fn(() => control)};
    const files = Object.assign(new Manager(), {guiFolder, guiServer, ensureSitchBrowser: () => ({})});
    files.ensureBrowseButton('Featured');
    files.ensureBrowseButton('All');
    expect(guiFolder.add).toHaveBeenCalledTimes(isMobile ? 1 : 0);
    expect(guiServer.add).toHaveBeenCalledTimes(isMobile ? 0 : 1);
    expect(control.tooltip).toHaveBeenLastCalledWith('All');
});
