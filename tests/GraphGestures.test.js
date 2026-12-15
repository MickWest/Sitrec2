import {jest} from "@jest/globals";
import {dragCurve, segmentAt} from "../src/timeline/GraphGestures";
import {graphScale} from "../src/timeline/GraphRange";

function setup(keys, kind = "number", interpolation = kind === "number" ? "linear" : "hold") {
    const t = {data:{keys, kind, interpolation}, target:{min:0, max:10, step:.1}};
    const canvas = {setPointerCapture:jest.fn()};
    const pos = e => Math.round(e.offsetX);
    const line = {
        t, canvas, row:{classList:{contains:() => true}}, x:x => x, pos,
        y:v => kind === "number" || kind === "boolean" ? v * 10 : 0,
        toValue:(e, fallback) => kind === "boolean" ? e.offsetY >= 5 :
            kind === "number" ? e.offsetY / 10 : fallback,
    };
    const m = {
        frame:()=>12, frames:()=>101, locked:()=>false,
        snapshot:()=>keys, preview:(t, next)=>{ t.data.keys = next; }, history:jest.fn(),
    };
    const editor = {m, seek:jest.fn(), media:{snap:false}, refresh:jest.fn()};
    const event = (x,y,shiftKey) => ({offsetX:x, offsetY:y*10, clientX:x, clientY:y*10, shiftKey, pointerId:1});
    return {
        t, m, editor, canvas,
        start(x, y, index) {
            const down = event(x, y);
            const key = index == null ? segmentAt(line, down) : keys[index];
            expect(key).toBeDefined();
            dragCurve(editor, line, down, pos, key, index == null);
        },
        move:(...args)=>canvas.onpointermove(event(...args)),
        end:()=>canvas.onlostpointercapture()
    };
}

test("a parameter point cannot cross either neighbor, even with a large pointer jump", () => {
    const original = [[10,1],[30,3],[50,5]];
    const g = setup(original);
    g.start(30,3,1);
    g.move(99,4.14);
    expect(g.t.data.keys).toEqual([[10,1],[49,4.1],[50,5]]);
    g.move(0,1.5);
    expect(g.t.data.keys).toEqual([[10,1],[11,1.5],[50,5]]);
    g.end();
    expect(g.m.graphDrag).toBeNull();
    expect(g.m.history).toHaveBeenCalledTimes(1);
    expect(g.m.history).toHaveBeenCalledWith(original);
});

test.each(["linear","smooth"])("%s segment moves as a unit within time and value limits", mode => {
    const g = setup([[10,1],[20,2],[50,6],[80,8]], "number", mode);
    g.start(35,4);
    g.move(90,10);
    expect(g.t.data.keys).toEqual([[10,1],[49,6],[79,10],[80,8]]);
    g.move(5,0);
    expect(g.t.data.keys).toEqual([[10,1],[11,0],[41,4],[80,8]]);
    g.end();
    expect(g.m.history).toHaveBeenCalledTimes(1);
});

test("cancel restores the original keys even after splitting a long flat hold", () => {
    const original = [[0,2],[20,2],[50,2],[70,2]];
    const g = setup(original);
    g.start(35,2);
    g.move(35,4);
    expect(g.t.data.keys).toEqual([[0,2],[20,2],[21,4],[49,4],[50,2],[70,2]]);
    g.canvas.onpointercancel();
    g.end();
    expect(g.t.data.keys).toEqual(original);
    expect(g.m.history).not.toHaveBeenCalled();
});

test.each([[4,2,[[10,5],[50,3]]],[78,3,[[10,2],[50,5]]]])("extrapolation at frame %i adjusts only the endpoint value", (f, v, expected) => {
    const g = setup([[10,2],[50,3]]);
    g.start(f,v);
    g.move(f+13,5);
    g.end();
    expect(g.t.data.keys).toEqual(expected);
    expect(g.editor.seek).toHaveBeenLastCalledWith(f);
});

test("Shift locks the dominant axis and a round trip produces no undo entry", () => {
    const g = setup([[10,1],[20,2],[50,6],[80,8]]);
    g.start(35,4);
    g.move(55,5,true);
    expect(g.t.data.keys[1]).toEqual([40,2]);
    g.move(35,4);
    g.end();
    expect(g.m.history).not.toHaveBeenCalled();
});

test("dragging a flag plateau changes the held state and keeps the next state intact", () => {
    const g = setup([[10,false],[50,false],[80,true]],"boolean");
    g.start(30,0);
    g.move(36,1);
    g.end();
    expect(g.t.data.keys).toEqual([[16,true],[56,false],[80,true]]);
});

test.each([["string","hello","world"],["option",7,1],["color","#123456","#654321"]])(
    "%s segments move in time without changing their typed payload", (kind, first, second) => {
        const g = setup([[10,first],[50,second]],kind);
        g.start(30,0);
        g.move(42,5);
        g.end();
        expect(g.t.data.keys).toEqual([[22,first],[62,second]]);
    });

test("untrusted tracks stay locked, numeric controls start at their menu limits", () => {
    const g = setup([[10,1],[20,2]]);
    g.t.locked = true;
    g.start(10,1,0);
    expect(g.canvas.setPointerCapture).not.toHaveBeenCalled();
    expect(graphScale(g.t,0,100)).toEqual([0,10]);
});
