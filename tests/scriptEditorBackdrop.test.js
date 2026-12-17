/** @jest-environment jsdom */
import {jest} from "@jest/globals";
import {CScriptEditorWindow} from "../src/scriptedVideo/ScriptEditorWindow";

jest.mock("../src/nodes/CNodeView", () => ({CNodeView:class {}}));
jest.mock("../src/DragResizeUtils", () => ({}));
jest.mock("../src/SurfaceInteraction", () => ({registerSurfaceInteraction:() => () => {}}));

afterEach(() => {
    jest.restoreAllMocks();
    localStorage.removeItem("sitrec_scripting_auto_comments");
    document.body.replaceChildren();
});

function openEditor(source) {
    const sv = {
        tabs:[{name:"Script", text:source}], activeTab:0, _loadTabs() {}, activeTabText:() => source,
        timeline:{attach() {}}, _parsedScript:source, outFps:60,
        events:[{type:"wait", line:1, start:0, dur:Number(source.split(" ")[1])}]
    };
    const editor = Object.assign(Object.create(CScriptEditorWindow.prototype), {sv});
    const content = editor._buildEditorContent();
    document.body.replaceChildren(content);
    return {editor, input:content.querySelector("input[type=checkbox]")};
}

test("Insert Image reuses a named asset and offers a file picker for new images", () => {
    const {editor} = openEditor("wait 1");
    editor.sv.images = {assets:new Map([["My slide",{}]])};
    editor._targetOptions = editor._viewOptions = editor._settingOptions = () => [];
    editor._insertSnippet = jest.fn();
    editor.openInsertPalette();
    const [command, image] = editor._palette.querySelectorAll("select");
    command.value = "image";
    command.dispatchEvent(new Event("change"));
    expect(image.value).toBe("My slide");
    const file = editor._palette.querySelector("input[type=file]");
    expect(file.style.display).toBe("none");
    image.value = "";
    image.dispatchEvent(new Event("change"));
    expect(file.style.display).toBe("");
    image.value = "My slide";
    [...editor._palette.querySelectorAll("button")].find(b => b.textContent === "Insert").click();
    expect(editor._insertSnippet).toHaveBeenCalledWith('image "My slide" 3');
});

test("Image warns before import and removes only the confirmed library image", () => {
    const {editor} = openEditor("wait 1");
    const assets = new Map([["First", {}], ["Second", {}]]);
    Object.assign(editor.sv, {images:{assets}, stopAll:jest.fn(), doParse:jest.fn()});
    editor._targetOptions = editor._viewOptions = editor._settingOptions = () => [];
    editor.openInsertPalette();
    const [command, image] = editor._palette.querySelectorAll("select");
    const button = text => [...editor._palette.querySelectorAll("button")].find(b => b.textContent === text);
    const select = (el, value) => {
        el.value = value;
        el.dispatchEvent(new Event("change"));
    };
    const remove = button("Remove Image");
    expect(remove.hidden).toBe(true);
    select(command, "image");
    expect(editor._palette.textContent).toMatch(/Sharing.*every image.*unused.*metadata/);
    expect(remove.hidden).toBe(false);
    remove.click();
    expect(assets.size).toBe(2);
    expect(button("Insert").disabled).toBe(true);
    select(image, "Second");
    expect(button("Insert").disabled).toBe(false);
    button("Remove Image").click();
    button("Confirm Removal").click();
    expect([...assets.keys()]).toEqual(["First"]);
    expect([...image.options].map(o => o.value)).toEqual(["First", ""]);
    expect(remove.hidden).toBe(true);
    expect(editor.sv.stopAll).toHaveBeenCalled();
    expect(editor.sv.doParse).toHaveBeenCalled();
    editor.closeInsertPalette();
});

test("the script textarea opts out of Grammarly overlays", () => {
    const {editor} = openEditor("wait 1");
    for (const key of ["data-gramm", "data-gramm_editor", "data-enable-grammarly"]) {
        expect(editor.textarea.getAttribute(key)).toBe("false");
    }
});

test("hovering a shared duration identifies the linked blocks even after a view on the same line", () => {
    const {editor} = openEditor("shot(3); wait(3);");
    const sv = editor.sv;
    sv.events = [
        {line:1, type:"view", dur:0},
        {line:1, type:"text", dur:3, spans:{dur:{start:5, end:6}}},
        {line:1, type:"wait", dur:3, spans:{dur:{start:5, end:6}}},
        {line:1, type:"wait", dur:3, spans:{dur:{start:14, end:15}}}
    ];
    sv.timeline.draw = jest.fn();
    editor._numberAtPointer = col => editor._editableNumberAt(0, col);
    editor._onEditorHover(5);
    expect(sv._hoverSeg).toBe(sv.events[1]);
    expect(editor.backdrop.querySelector("span").style.outline).toContain("#65f5ff");
    editor._onEditorHover(14);
    expect(sv._hoverSeg).toBe(sv.events[3]);
    expect(editor.backdrop.querySelector("span").style.outline).toContain("#ffd24a");
});

test("fresh editors restore both Auto comments choices across scripts", () => {
    const first = openEditor("wait 1");
    expect(first.input.checked).toBe(false);
    first.input.click();
    const second = openEditor("wait 2");
    expect(second.input.checked).toBe(true);
    expect(second.editor.backdrop.textContent).toContain("# Keep the camera still for 2 s");
    expect(second.editor.getText()).toBe("wait 2");
    second.input.click();
    const third = openEditor("wait 3");
    expect(third.input.checked).toBe(false);
    third.editor._renderBackdrop();
    expect(third.editor.backdrop.textContent).toBe("wait 3");
});

test("the checkbox still works when browser storage is unavailable", () => {
    jest.spyOn(window, "localStorage", "get").mockImplementation(() => { throw new Error("blocked"); });
    const {editor, input} = openEditor("wait 5");
    expect(input.checked).toBe(false);
    input.click();
    expect(editor.backdrop.textContent).toContain("# Keep the camera still for 5 s");
});

test("Auto comments only changes the backdrop and preserves selection, scroll and editable numbers", () => {
    const toolbar = document.createElement("div");
    const wrap = document.createElement("div");
    const textarea = document.createElement("textarea"), backdrop = document.createElement("div");
    wrap.append(backdrop, textarea);
    document.body.append(toolbar, wrap);
    const source = "wait 1\nset option true\n";
    textarea.value = source;
    textarea.setSelectionRange(5, 6);
    textarea.scrollTop = 40;
    const sv = {_parsedScript:source, outFps:60, events:[
        {type:"wait", line:1, start:0, dur:1, spans:{dur:{start:5, end:6}}},
        {type:"set", line:2, start:1, dur:0, path:"<b>test</b>\noption", value:true}
    ], _anyEventOnLine:line => sv.events[line-1]};
    const ed = Object.assign(Object.create(CScriptEditorWindow.prototype), {textarea, backdrop, sv});
    ed._addAutoCommentsToggle(toolbar);
    const input = toolbar.querySelector("input[type=checkbox]");
    expect(input.checked).toBe(false);
    input.click();
    expect(backdrop.querySelectorAll(".script-auto-comment")).toHaveLength(2);
    expect(backdrop.textContent).toContain("wait 1  # Keep the camera still for 1 s");
    expect(backdrop.textContent).toContain("<b>test</b> option");
    expect(backdrop.querySelector(".script-auto-comment b")).toBeNull();
    expect(backdrop.textContent.split("\n")).toHaveLength(3);
    expect(wrap.scrollTop).toBe(40);
    expect(ed.getText()).toBe(source);
    expect(textarea.value.slice(textarea.selectionStart, textarea.selectionEnd)).toBe("1");
    expect(ed._editableNumberAt(0, 5, 2).text).toBe("1");
    expect(ed._editableNumberAt(0, 7, 2)).toBeNull();
    textarea.setRangeText("2", 5, 6, "end");
    ed._renderBackdrop();
    expect(backdrop.textContent).not.toContain("#");
    sv._parsedScript = ed.getText();
    sv.events = [{...sv.events[0], dur:2}];
    ed._renderBackdrop();
    expect(backdrop.textContent).toContain("wait 2  # Keep the camera still for 2 s");
    input.click();
    expect(textarea.scrollTop).toBe(40);
    expect(backdrop.textContent).toBe("wait 2\nset option true\n\u200b");
    expect(ed.getText()).toBe("wait 2\nset option true\n");
    toolbar.remove();
    wrap.remove();
});

test("revealing an event opens the editor and centers its selected line without changing the text", () => {
    const textarea = document.createElement("textarea");
    textarea.style.cssText = "line-height:16px;padding:6px";
    Object.defineProperty(textarea, "clientHeight", {value:160});
    const backdrop = document.createElement("div");
    const editor = Object.assign(Object.create(CScriptEditorWindow.prototype), {
        textarea, backdrop, sv:{}, show:jest.fn()
    });
    const text = "wait 1\n".repeat(90) + "view look\n" + "wait 2\n".repeat(90);
    textarea.value = text;
    textarea.scrollLeft = 80;
    editor.selectLine(91);
    expect(editor.show).toHaveBeenCalledTimes(1);
    expect(textarea.value.slice(textarea.selectionStart, textarea.selectionEnd)).toBe("view look");
    expect(textarea.scrollTop).toBe(6 + 90.5 * 16 - 80);
    expect(backdrop.scrollTop).toBe(textarea.scrollTop);
    expect(textarea.scrollLeft).toBe(0);
    expect(textarea.value).toBe(text);
});

test.each(["", "\n", "\n\n"])("the highlighted script keeps the last row when the file ends in %j", ending => {
    const textarea = document.createElement("textarea");
    const backdrop = document.createElement("div");
    const editor = Object.assign(Object.create(CScriptEditorWindow.prototype), {textarea, backdrop, sv:{}});
    const text = "wait 1\n".repeat(200) + "view main\nwait 2" + ending;
    textarea.value = text;
    const start = text.indexOf("view main");
    textarea.setSelectionRange(start, start + 9);
    textarea.scrollTop = 3100.5;
    textarea.scrollLeft = 12;
    editor._renderBackdrop();
    expect(backdrop.querySelector("b").textContent).toBe("view main");
    expect([backdrop.scrollTop, backdrop.scrollLeft]).toEqual([3100.5, 12]);
    expect(textarea.value.slice(textarea.selectionStart, textarea.selectionEnd)).toBe("view main");
    textarea.setRangeText("view look", start, start + 9, "end");
    editor._renderBackdrop();
    expect(backdrop.querySelector("b").textContent).toBe("view look");
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    editor._renderBackdrop();
    // jsdom has no line layout. Check the last row has inline content even
    // when the cursor's <b> lands on an otherwise empty line.
    expect(backdrop.textContent).toBe(textarea.value + (ending ? "\u200b" : ""));
    expect(editor.getText()).toBe(text.replace("view main", "view look"));
});
