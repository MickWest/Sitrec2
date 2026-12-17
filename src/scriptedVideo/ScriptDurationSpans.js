import {parse} from "acorn";
import {COMMAND_ALIASES} from "./ScriptCommands";

function writeTarget(node) {
    switch (node.type) {
        case "VariableDeclarator": return node.id;
        case "UpdateExpression": return node.argument;
        case "CatchClause": return node.param;
        case "AssignmentExpression": return node.left;
        case "ForOfStatement":
        case "ForInStatement":
            // VariableDeclarator handles a declaration in the loop header.
            return node.left.type === "VariableDeclaration" ? null : node.left;
    }
}

// The recorded stack identifies an invocation, including which call on a line.
// Index the line-preserving JS once per script. Keep the enclosing functions so
// we can follow a parameter through a helper or a closure such as at(t, () => …).
function indexCalls(code) {
    const calls = new Map();
    function visit(node, scope, parent) {
        if (!node?.type) return;
        if (node.params) {
            const name = node.id?.name ?? (parent.type === "VariableDeclarator" ? parent.id.name : null);
            const params = node.params.map(p => (p.type === "AssignmentPattern" ? p.left : p).name);
            scope = {name, outer:scope, params, writes:new Set(), ambiguous:params.includes(undefined)};
        }
        if (node.type === "CallExpression" && node.callee.type === "Identifier") {
            const {line, column} = node.loc.start;
            calls.set(line + ":" + (column + 1), {node, scope});
        }
        // A reassigned or shadowed parameter need not represent the caller's
        // duration, even if both happen to have the same numeric value.
        if (scope) {
            const target = writeTarget(node);
            if (target?.type === "Identifier") scope.writes.add(target.name);
            else if (target && target.type !== "MemberExpression") scope.ambiguous = true;
        }
        for (const child of Object.values(node)) {
            if (Array.isArray(child)) {
                for (const item of child) visit(item, scope, node);
            } else if (child?.type) visit(child, scope, node);
        }
    }
    visit(parse(code, {ecmaVersion:"latest", locations:true, allowAwaitOutsideFunction:true,
        allowReturnOutsideFunction:true}));
    return calls;
}

function argument(call, index) {
    const args = call.node.arguments;
    if (index < 0 || args.slice(0, index + 1).some(a => a.type === "SpreadElement")) return null;
    return args[index];
}

// Only follow unchanged, positional arguments. Never pick a number by value:
// a frame, angle, offset or number in a caption may equal the duration.
export function makeDurationResolver(code) {
    let calls;
    return (event, index) => {
        if (!event.chain.length || index < 0) return;
        if (!calls) {
            try { calls = indexCalls(code); }
            catch { calls = new Map(); } // A newer JS dialect can still play without handles.
        }
        const frames = event.chain.map(site => calls.get(site.line + ":" + site.col));
        let frame = 0, call = frames[frame];
        const name = call?.node.callee.name;
        if (name !== event.type && COMMAND_ALIASES[name] !== event.type) return;
        let arg = argument(call, index);
        while (arg?.type === "Identifier") {
            let scope = call.scope;
            for (; scope; scope = scope.outer) {
                if (scope.ambiguous || scope.writes.has(arg.name)) return;
                index = scope.params.indexOf(arg.name);
                if (index >= 0) break;
            }
            if (!scope?.name) return;
            // Anonymous callbacks can put intermediate calls on the stack.
            frame = frames.findIndex((f, i) => i > frame && f?.node.callee.name === scope.name);
            if (frame < 0) return;
            call = frames[frame];
            arg = argument(call, index);
        }
        if (arg?.type !== "Literal" || arg.value !== event.dur || !/^\d*\.?\d+$/.test(arg.raw)) return;
        const {line, column:start} = arg.loc.start;
        const span = {start, end:arg.loc.end.column};
        // Keep navigation on the invocation even if the number is in a
        // shared helper body or on a continuation line.
        if (line !== event.line) span.line = line;
        return span;
    };
}
