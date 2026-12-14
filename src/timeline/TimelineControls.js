export function el(parent, tag, cls, text) {
    const item = parent.ownerDocument.createElement(tag);
    if (cls) item.className = cls;
    if (text !== undefined) item.textContent = text;
    parent.append(item);
    return item;
}

export function button(parent, text, title, click) {
    const b = el(parent, "button", "", text);
    b.title = title;
    b.onclick = click;
    return b;
}

export function drag(element, event, move, end = () => {}) {
    element.setPointerCapture(event.pointerId);
    element.onpointermove = move;
    element.onlostpointercapture = () => {
        element.onpointermove = element.onlostpointercapture = null;
        end();
    };
}
