// Two looks for a menu row that the plain lil-gui rows do not have. Each one is still an
// ordinary controller, so the Sitrec API finds it, and a panel copy of the folder has it too:
// MenuMirror's buildTwin gives the copy the same look.
//
// LINK ROW: controller.asLinkRow("On Track")
//
//   A button row drawn as a label on the left and the button on the right, like a value row:
//
//       On Track   [ Balloon          > ]
//
//   The label says what the link is, and the button's own text (its name) is the NAME of the
//   thing at the other end. A click opens that thing's menu. For the links between a track and
//   the objects on it (TrackObjectLinks.js). A full-width button with the text "Track: Balloon"
//   read as a heading, and "Track: Track 3" said the word two times.
//
//   The button's text changes when the other thing gets a new name. `_signatureName` is the
//   row's name for the copy of a folder in a panel (CustomManagerMirror.createGUISignature):
//   it does not change, so a rename does not make the panel build itself again while the user
//   types in its Name field.
//
// ACTION BUTTON: controller.asAction("start" | "stop" | "reset" | null)
//
//   A button with a tinted fill that says what kind of action it is: green starts a process
//   that takes time (a search, a fit, an analysis, a render), red stops one, and yellow resets
//   or clears its results. Red also marks a reset that deletes all of a tool's work, such as
//   Reset All Point Track, apart from the yellow ones that clear one part of it. The colors are design tokens (--sitrec-action-*, extra.css.js), with
//   a set for each theme. MenuMirror's syncTwin and the native controls follow the tint.
//
//   A button that is Start and Stop by turns gives a function of its name instead:
//   asAction(name => name === stopLabel ? "stop" : "start"). The tint then follows every later
//   name(), wherever in the code the name is set.
//
// DISPLAY ROW: controller.asDisplayRow()
//
//   A text row that only shows something: "Used For   Camera position, FOV". The text can be
//   selected and copied, but not edited. It is not disabled: a disabled row is dim, and dim
//   means "switched off" in these menus.
//
//   `_displayOnly` tells the Sitrec API to leave the row out when it looks for a control by
//   name (CSitrecAPI._matchController). A script's `set "Traverse Method" ...` finds the real
//   control "LOS Traverse Method" by a partial match; a display row with exactly that name
//   must not take it.

import {Controller} from "./js/lil-gui.esm";

const STYLE_ID = "lil-row-looks-style";

function injectStyles() {
    if (typeof document === "undefined" || document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    // The label of a link row is drawn by ::before, with the measures and the fill of a
    // row's .name: the panel fill in a menu, and none in a panel of the modern look
    // (ModernControlStyle.js does the same for .name).
    style.textContent = `
.lil-gui .controller.function.lil-link-row::before {
    content: attr(data-link-label);
    flex: 0 0 auto;
    box-sizing: border-box;
    min-width: var(--name-width);
    padding-left: 5px;
    padding-right: var(--spacing);
    line-height: var(--widget-height);
    white-space: nowrap;
    overflow: hidden;
    background: var(--sitrec-bg-panel);
}
.sitrec-modern .controller.function.lil-link-row::before { background: transparent; }
.lil-gui .controller.function.lil-link-row > .widget { flex: 1 1 0; width: auto; min-width: 0; }
.lil-gui .controller.function.lil-link-row button { display: flex; align-items: center; min-width: 0; }
.lil-gui .controller.function.lil-link-row button > .name { flex: 1 1 auto; min-width: 0; }
.lil-gui .controller.function.lil-link-row button::after {
    content: "\\203A";
    flex: 0 0 auto;
    padding: 0 6px 1px 4px;
    opacity: 0.7;
}
/* Action buttons. More classes than the modern panels' button rule (ModernControlStyle.js,
   three classes and an element), so the tint shows there too. A disabled button has no tint:
   a Stop that is red only while its process runs is gray, as other disabled rows, after it. */
.lil-gui .controller.function.lil-action-start:not(.disabled) button { background: var(--sitrec-action-start); }
.lil-gui .controller.function.lil-action-stop:not(.disabled) button { background: var(--sitrec-action-stop); }
.lil-gui .controller.function.lil-action-reset:not(.disabled) button { background: var(--sitrec-action-reset); }
@media (hover: hover) {
    .lil-gui .controller.function.lil-action-start:not(.disabled) button:hover { background: var(--sitrec-action-start-hover); }
    .lil-gui .controller.function.lil-action-stop:not(.disabled) button:hover { background: var(--sitrec-action-stop-hover); }
    .lil-gui .controller.function.lil-action-reset:not(.disabled) button:hover { background: var(--sitrec-action-reset-hover); }
}
.lil-gui .controller.function.lil-action-start:not(.disabled) button:active { background: var(--sitrec-action-start-active); }
.lil-gui .controller.function.lil-action-stop:not(.disabled) button:active { background: var(--sitrec-action-stop-active); }
.lil-gui .controller.function.lil-action-reset:not(.disabled) button:active { background: var(--sitrec-action-reset-active); }
.lil-gui .controller.string.lil-display-row input {
    background: transparent;
    color: inherit;
    cursor: default;
    text-overflow: ellipsis;
}
`;
    document.head.appendChild(style);
}

/**
 * Draw this button row as a label and a button. The button's text is the controller's name.
 * @param {string} label - the text on the left, e.g. "On Track"
 * @param {string} [signatureName] - a name for the row that does not change with the button's
 *        text; defaults to the label
 * @returns {Controller} this
 */
Controller.prototype.asLinkRow = function (label, signatureName) {
    injectStyles();
    this._linkRowLabel = String(label ?? "");
    this._signatureName = signatureName ?? this._signatureName ?? `link:${this._linkRowLabel}`;
    this.domElement.classList.add("lil-link-row");
    this.domElement.dataset.linkLabel = this._linkRowLabel;
    return this;
};

const ACTION_KINDS = ["start", "stop", "reset"];

function setActionKind(controller, kind) {
    const next = ACTION_KINDS.includes(kind) ? kind : null;
    for (const k of ACTION_KINDS) controller.domElement.classList.toggle(`lil-action-${k}`, k === next);
    controller._actionKind = next;
}

/**
 * Tint this button for the kind of action it is: "start" (green) for one that starts a process
 * that takes time, "stop" (red) for one that stops it, "reset" (yellow) for one that resets or
 * clears its results. null takes the tint away.
 *
 * A function of the button's name gives the kind for each name, now and after every later
 * name(): for a button that is Start and Stop by turns.
 * @param {"start"|"stop"|"reset"|null|function(string): ("start"|"stop"|"reset"|null)} kind
 * @returns {Controller} this
 */
Controller.prototype.asAction = function (kind) {
    injectStyles();
    if (typeof kind !== "function") {
        this._actionOf = null;
        setActionKind(this, kind);
        return this;
    }
    this._actionOf = kind;
    if (!this._actionFollowsName) {
        this._actionFollowsName = true;
        const name = this.name;
        this.name = function (...args) {
            // The tint first: a copy that the name change brings up to date (MenuMirror) then
            // gets the new tint with the new name.
            if (this._actionOf) setActionKind(this, this._actionOf(String(args[0])));
            return name.apply(this, args);
        };
    }
    setActionKind(this, kind(String(this._name ?? "")));
    return this;
};

/**
 * Make this text row a display: it shows a text that the user cannot edit, and the Sitrec
 * API does not take it for a control.
 * @returns {Controller} this
 */
Controller.prototype.asDisplayRow = function () {
    injectStyles();
    this._displayOnly = true;
    this.domElement.classList.add("lil-display-row");
    if (this.$input) {
        this.$input.readOnly = true;
        this.$input.tabIndex = -1;
    }
    return this;
};
