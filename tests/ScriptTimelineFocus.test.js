/** @jest-environment jsdom */
import {CScriptTimelineWidget} from "../src/scriptedVideo/ScriptTimelineWidget";

test("only the active timeline canvas takes browser zoom shortcuts", () => {
    const widget = Object.create(CScriptTimelineWidget.prototype);
    widget._zoomTimeline = jest.fn();
    const canvas = document.body.appendChild(document.createElement("canvas"));
    const dispose = widget.attachKeyZoom(canvas);
    const zoom = target => target.dispatchEvent(new KeyboardEvent("keydown",
        {bubbles: true, cancelable: true, key: "+", ctrlKey: true}));
    expect(zoom(document.body)).toBe(true);
    expect(zoom(canvas)).toBe(false);
    dispose();
    expect(zoom(canvas)).toBe(true);
    expect(widget._zoomTimeline).toHaveBeenCalledTimes(1);
});
