
// the page structure consists of either a single div that contains everything
// or multiple divs with id's of "BannerTop", "Content", "ControlsBottom", and "BannerBottom"
// this is controlled by these environment variables
// BANNER_ACTIVE=true
// BANNER_TOP_TEXT=NOTIFICATION MESSAGE
// BANNER_BOTTOM_TEXT=NOTIFICATION MESSAGE
// BANNER_COLOR=#FFFFFF
// BANNER_BACKGROUND_COLOR=#004000
// BANNER_HEIGHT=20
// BANNER_TEXT_HEIGHT=16
// BANNER_BORDER_COLOR=#FF0000
// BANNER_FONT="Arial"


import {parseBoolean} from "./utils";
import {getEnv, getEnvBool, getEnvNumber} from "./envUtils";

let setupDone = false;

// Height of the controls area at the bottom (frame slider and buttons)
// Reduced from 40px to 28px, then to 20px (30% thinner than 28px) to minimize vertical space
const CONTROLS_HEIGHT = "var(--playback-height, 20px)";

// Default sidebar width
const SIDEBAR_WIDTH = 250;

// Sidebar state
let leftSidebarVisible = false;
let rightSidebarVisible = false;
let leftSidebarMenus = [];
let rightSidebarMenus = [];

// Center sidebar state
let centerSidebarVisible = false;
let centerSidebarMenus = [];
let centerSidebar = null;
let centerDividerFraction = 0.5; // fraction of Content width where divider is
let centerSidebarSuspended = false;
let centerWidgetsVisible = true;
let suspendedDividerFraction = 0.5;

// Hidden widgets retain their rail position without reserving empty canvas
// space. The same rails serve menu folders, composed control panels and docked
// views. Call this when an occupant of a rail is added, removed, shown or hidden.
export function refreshSidebarVisibility() {
    updateContentWidth();
}

export function setupPageStructure() {
    if (setupDone) return;
    setupDone = true;
    const timelineStyle = document.createElement("style");
    timelineStyle.textContent = `
        .controller.keyframed .name { color: #64cdfb; }
    `;
    document.head.appendChild(timelineStyle);

    // Set body background to black to match the application theme
    document.body.style.backgroundColor = '#000000';

    // if banner is not active, then we have content and controls divs
    if (!getEnvBool("BANNER_ACTIVE", process.env.BANNER_ACTIVE)) {
        // create the container div, with ID of "Content"
        const container = document.createElement('div');
        container.id = "Content";
        // full screen minus controls at bottom (controls height + 10px offset from bottom + 4px padding)
        container.style.position = 'absolute';
        container.style.width = '100%';
        container.style.height = `calc(100% - ${CONTROLS_HEIGHT} - 14px - var(--timeline-height, 0px))`;
        container.style.overflow = 'hidden';

        // disable touch actions to prevent scrolling
        container.style.touchAction = 'none';

        document.body.append(container)

        // create the controls div at the bottom
        const controlsBottom = document.createElement('div');
        controlsBottom.id = "ControlsBottom";
        controlsBottom.style.position = 'absolute';
        controlsBottom.style.bottom = '10px'; // Moved up 10px from bottom
        controlsBottom.style.width = '100%';
        controlsBottom.style.height = CONTROLS_HEIGHT;
        controlsBottom.style.overflow = 'hidden';
        controlsBottom.style.backgroundColor = '#000000'; // Black background
        controlsBottom.style.paddingBottom = '4px'; // Add padding at the bottom
        controlsBottom.style.paddingRight = '0';
        document.body.append(controlsBottom);

        return;
    }

    // if we have a banner, then we have multiple divs
    // create the top banner
    const bannerTop = document.createElement('div');
    bannerTop.id = "BannerTop";
    bannerTop.style.position = 'absolute';
    bannerTop.style.width = '100%';
    bannerTop.style.height = getEnv("BANNER_HEIGHT", process.env.BANNER_HEIGHT) + 'px';
    bannerTop.style.backgroundColor = getEnv("BANNER_BACKGROUND_COLOR", process.env.BANNER_BACKGROUND_COLOR);
    bannerTop.style.color = getEnv("BANNER_COLOR", process.env.BANNER_COLOR);
    bannerTop.style.textAlign = 'center';
    bannerTop.style.fontFamily = getEnv("BANNER_FONT", process.env.BANNER_FONT);
    bannerTop.style.fontSize = getEnv("BANNER_TEXT_HEIGHT", process.env.BANNER_TEXT_HEIGHT) + 'px';
    bannerTop.style.lineHeight = getEnv("BANNER_HEIGHT", process.env.BANNER_HEIGHT) + 'px';
  //  bannerTop.style.borderBottom = '1px solid ' + process.env.BANNER_BORDER_COLOR;
    bannerTop.textContent = getEnv("BANNER_TOP_TEXT", process.env.BANNER_TOP_TEXT);
    document.body.append(bannerTop);

    // create the content div, accounting for top banner, controls, and bottom banner (+ 10px offset + 4px padding)
    const container = document.createElement('div');
    container.id = "Content";
    container.style.position = 'absolute';
    container.style.width = '100%';
    container.style.height = 'calc(100% - ' + (2 * getEnv("BANNER_HEIGHT", process.env.BANNER_HEIGHT) + 14) + 'px - ' + CONTROLS_HEIGHT + ' - var(--timeline-height, 0px))';
    container.style.top = getEnv("BANNER_HEIGHT", process.env.BANNER_HEIGHT) + 'px';
    container.style.overflow = 'hidden';
    document.body.append(container)

    const test = document.getElementById("Content");
    console.log(test)

    // create the controls div above the bottom banner
    const controlsBottom = document.createElement('div');
    controlsBottom.id = "ControlsBottom";
    controlsBottom.style.position = 'absolute';
    controlsBottom.style.bottom = (parseInt(getEnv("BANNER_HEIGHT", process.env.BANNER_HEIGHT)) + 10) + 'px'; // Moved up 10px from banner
    controlsBottom.style.width = '100%';
    controlsBottom.style.height = CONTROLS_HEIGHT;
    controlsBottom.style.overflow = 'hidden';
    controlsBottom.style.backgroundColor = '#000000'; // Black background
    controlsBottom.style.paddingBottom = '4px'; // Add padding at the bottom
    controlsBottom.style.paddingRight = '0';
    document.body.append(controlsBottom);

    // create the bottom banner
    const bannerBottom = document.createElement('div');
    bannerBottom.id = "BannerBottom";
    bannerBottom.style.position = 'absolute';
    // position at the bottom
    bannerBottom.style.bottom = 0;
    bannerBottom.style.width = '100%';
    bannerBottom.style.height = getEnv("BANNER_HEIGHT", process.env.BANNER_HEIGHT) + 'px';
    bannerBottom.style.backgroundColor = getEnv("BANNER_BACKGROUND_COLOR", process.env.BANNER_BACKGROUND_COLOR);
    bannerBottom.style.color = getEnv("BANNER_COLOR", process.env.BANNER_COLOR);
    bannerBottom.style.textAlign = 'center';
    bannerBottom.style.fontSize = getEnv("BANNER_TEXT_HEIGHT", process.env.BANNER_TEXT_HEIGHT) + 'px';
    bannerBottom.style.fontFamily = getEnv("BANNER_FONT", process.env.BANNER_FONT);
    bannerBottom.style.lineHeight = getEnv("BANNER_HEIGHT", process.env.BANNER_HEIGHT) + 'px';
  //  bannerBottom.style.borderTop = '1px solid ' + process.env.BANNER_BORDER_COLOR;
    bannerBottom.textContent = getEnv("BANNER_BOTTOM_TEXT", process.env.BANNER_BOTTOM_TEXT);
    document.body.append(bannerBottom);


}

// Helper function to get the controls container
export function getControlsContainer() {
    return document.getElementById("ControlsBottom");
}

// Helper function to toggle controls visibility
let controlsHidden = false;

export function toggleControlsVisibility() {
    const controlsBottom = document.getElementById("ControlsBottom");
    const content = document.getElementById("Content");
    
    if (!controlsBottom || !content) return;
    
    controlsHidden = !controlsHidden;
    
    if (controlsHidden) {
        // Hide controls and expand content to full screen
        controlsBottom.style.display = 'none';
        content.style.height = 'calc(100% - var(--timeline-height, 0px))';
    } else {
        // Show controls and restore content height
        controlsBottom.style.display = 'block';
        
        // Restore original height based on whether banner is active (accounting for 10px offset + 4px padding)
        if (!getEnvBool("BANNER_ACTIVE", process.env.BANNER_ACTIVE)) {
            content.style.height = `calc(100% - ${CONTROLS_HEIGHT} - 14px - var(--timeline-height, 0px))`;
        } else {
            content.style.height = 'calc(100% - ' + (2 * getEnv("BANNER_HEIGHT", process.env.BANNER_HEIGHT) + 14) + 'px - ' + CONTROLS_HEIGHT + ' - var(--timeline-height, 0px))';
        }
    }
}

export function areControlsHidden() {
    return controlsHidden;
}

// The menu bar is a strip MENU_BAR_HEIGHT px high with a line of MENU_BAR_BORDER px under it
// (CGuiMenuBar draws both, as #menuBarBlackBar). MENU_BAR_BOTTOM is the first row below that
// line, and it is where the views start (ViewMan.topPx).
//
// One definition, because these used to be three numbers in three files: 24 for the views, 25
// here and 25 + 1 for the bar. The views then started 2 px inside the bar, which painted over
// their top two rows. A video at 100% zoom fills its view exactly, so it lost its top edge.
export const MENU_BAR_HEIGHT = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)")?.matches ? 40 : 25;
export const MENU_BAR_BORDER = 1;
export const MENU_BAR_BOTTOM = MENU_BAR_HEIGHT + MENU_BAR_BORDER;

function createSidebar(id, side) {
    const sidebar = document.createElement('div');
    sidebar.id = id;
    sidebar.style.position = 'absolute';
    sidebar.style[side] = '0px';
    sidebar.style.width = SIDEBAR_WIDTH + 'px';
    sidebar.style.backgroundColor = '#1a1a1a';
    sidebar.style.borderLeft = side === 'right' ? '1px solid #444' : 'none';
    sidebar.style.borderRight = side === 'left' ? '1px solid #444' : 'none';
    sidebar.style.zIndex = '4500';
    sidebar.style.display = 'none';
    sidebar.style.overflowY = 'auto';
    sidebar.style.overflowX = 'hidden';
    
    let topOffset = MENU_BAR_HEIGHT;
    if (getEnvBool("BANNER_ACTIVE", process.env.BANNER_ACTIVE)) {
        topOffset += parseInt(getEnv("BANNER_HEIGHT", process.env.BANNER_HEIGHT));
    }
    sidebar.style.top = topOffset + 'px';
    sidebar.style.height = `calc(100% - ${topOffset}px)`;
    
    document.body.appendChild(sidebar);
    return sidebar;
}

function createCenterSidebar() {
    const sidebar = document.createElement('div');
    sidebar.id = 'CenterSidebar';
    sidebar.style.position = 'absolute';
    sidebar.style.width = SIDEBAR_WIDTH + 'px';
    sidebar.style.backgroundColor = '#1a1a1a';
    sidebar.style.borderLeft = '1px solid #444';
    sidebar.style.borderRight = '1px solid #444';
    sidebar.style.zIndex = '4500';
    sidebar.style.display = 'none';
    sidebar.style.overflowY = 'auto';
    sidebar.style.overflowX = 'hidden';

    let topOffset = MENU_BAR_HEIGHT;
    if (getEnvBool("BANNER_ACTIVE", process.env.BANNER_ACTIVE)) {
        topOffset += parseInt(getEnv("BANNER_HEIGHT", process.env.BANNER_HEIGHT));
    }
    sidebar.style.top = topOffset + 'px';
    sidebar.style.height = `calc(100% - ${topOffset}px)`;

    document.body.appendChild(sidebar);

    // Reposition on window resize
    window.addEventListener('resize', updateContentWidth);

    return sidebar;
}

let leftSidebar = null;
let rightSidebar = null;

export function ensureSidebarsCreated() {
    if (!leftSidebar) {
        leftSidebar = createSidebar('LeftSidebar', 'left');
    }
    if (!rightSidebar) {
        rightSidebar = createSidebar('RightSidebar', 'right');
    }
    if (!centerSidebar) {
        centerSidebar = createCenterSidebar();
    }
}

// A side rail has three kinds of occupant. Menus and native widgets register in the
// lists above. A docked view does not: CNodeView appends its div to the rail directly.
// Only a hidden widget gives up its space, so a rail closes when hidden widgets are
// all that it shows. With no hidden widget in the rail, the visible flag decides.
function railShown(sidebar, flagVisible, menus) {
    if (!sidebar || !flagVisible) return false;
    const hiddenSlots = menus.filter(gui => gui._widgetHidden).map(gui => gui.domElement.parentElement);
    if (hiddenSlots.length === 0) return true;
    return Array.from(sidebar.children).some(child => !hiddenSlots.includes(child) && child.style.display !== 'none');
}

// When a saved sidebar cannot fit beside the scene, keep it available
// as a drawer. Its temporary open state is local to this screen.
let openRail = null;
const railButtons = new Map();
function updateRailButton(rail, side, available) {
    if (!rail) return;
    let button = railButtons.get(rail);
    if (!button && available) {
        button = document.createElement("button");
        button.type = "button";
        button.className = "sidebar-toggle";
        button.style[side] = "0";
        button.setAttribute("aria-controls", rail.id);
        button.setAttribute("aria-label", "Toggle " + side + " sidebar");
        button.dataset.interactionNative = "true";
        button.onclick = () => {
            openRail = openRail === rail ? null : rail;
            updateContentWidth();
        };
        document.body.append(button);
        railButtons.set(rail, button);
    }
    if (!button) return;
    if (!available && openRail === rail) openRail = null;
    button.hidden = !available;
    button.setAttribute("aria-expanded", String(openRail === rail));
    button.textContent = openRail === rail ? "×" : side === "left" ? "»" : "«";
}

function updateContentWidth() {
    const content = document.getElementById("Content");
    const controls = document.getElementById("ControlsBottom");
    if (!content) return;

    let leftOffset = 0;
    let rightOffset = 0;

    const hasVisible = menus => menus.some(gui => !gui._widgetHidden);
    const leftVisible = railShown(leftSidebar, leftSidebarVisible, leftSidebarMenus);
    const rightVisible = railShown(rightSidebar, rightSidebarVisible, rightSidebarMenus);
    const centerVisible = hasVisible(centerSidebarMenus);
    const centerChanged = centerWidgetsVisible !== centerVisible;
    centerWidgetsVisible = centerVisible;
    const drawers = window.matchMedia?.("(pointer: coarse)").matches &&
        window.innerWidth - (Number(leftVisible) + Number(rightVisible)) * SIDEBAR_WIDTH < 480;
    updateRailButton(leftSidebar, "left", drawers && leftVisible);
    updateRailButton(rightSidebar, "right", drawers && rightVisible);
    if (leftSidebar) leftSidebar.style.display = leftVisible && (!drawers || openRail === leftSidebar) ? 'block' : 'none';
    if (rightSidebar) rightSidebar.style.display = rightVisible && (!drawers || openRail === rightSidebar) ? 'block' : 'none';
    if (centerSidebar) centerSidebar.style.display = centerSidebarVisible && centerVisible ? 'block' : 'none';
    // On small screens rails overlay the sky; they cannot consume its width.
    if (!drawers && window.innerWidth > 760) {
        if (leftVisible) leftOffset = SIDEBAR_WIDTH;
        if (rightVisible) rightOffset = SIDEBAR_WIDTH;
    }
    const changed = content.style.left !== leftOffset + 'px' || content.style.right !== rightOffset + 'px';
    
    content.style.left = leftOffset + 'px';
    content.style.right = rightOffset + 'px';
    // The script dock shares the space between the sidebars with the scene.
    content.style.setProperty("--workspace-width", `calc(100% - ${leftOffset + rightOffset}px)`);
    content.style.width = `calc(100% - ${leftOffset + rightOffset}px)`;
    
    if (controls) {
        controls.style.left = leftOffset + 'px';
        controls.style.right = rightOffset + 'px';
        controls.style.width = `calc(100% - ${leftOffset + rightOffset}px)`;
    }

    // Reposition center sidebar if visible
    updateCenterSidebarPosition();

    if (changed || centerChanged) window.dispatchEvent(new Event('resize'));
}

export function showLeftSidebar() {
    ensureSidebarsCreated();
    if (leftSidebar && !leftSidebarVisible) {
        leftSidebar.style.display = 'block';
        leftSidebarVisible = true;
        updateContentWidth();
    }
}

export function hideLeftSidebar() {
    if (leftSidebar && leftSidebarVisible) {
        leftSidebar.style.display = 'none';
        leftSidebarVisible = false;
        leftSidebarMenus = [];
        updateContentWidth();
    }
}

export function showRightSidebar() {
    ensureSidebarsCreated();
    if (rightSidebar && !rightSidebarVisible) {
        rightSidebar.style.display = 'block';
        rightSidebarVisible = true;
        updateContentWidth();
    }
}

export function hideRightSidebar() {
    if (rightSidebar && rightSidebarVisible) {
        rightSidebar.style.display = 'none';
        rightSidebarVisible = false;
        rightSidebarMenus = [];
        updateContentWidth();
    }
}

export function addMenuToLeftSidebar(menuGui) {
    ensureSidebarsCreated();
    showLeftSidebar();
    
    if (!leftSidebarMenus.includes(menuGui)) {
        leftSidebarMenus.push(menuGui);
    }
    
    leftSidebar.appendChild(menuGui.domElement.parentElement);
    
    const container = menuGui.domElement.parentElement;
    container.style.position = 'relative';
    container.style.left = '0px';
    container.style.top = '0px';
    container.style.width = '100%';
    container.style.height = 'auto';
    // Ensure previously hidden slot containers become visible when moved to a sidebar
    container.style.display = 'block';
    
    menuGui.domElement.style.position = 'relative';
    menuGui.domElement.style.width = '100%';
    updateContentWidth();
}

export function addMenuToRightSidebar(menuGui) {
    ensureSidebarsCreated();
    showRightSidebar();
    
    if (!rightSidebarMenus.includes(menuGui)) {
        rightSidebarMenus.push(menuGui);
    }
    
    rightSidebar.appendChild(menuGui.domElement.parentElement);
    
    const container = menuGui.domElement.parentElement;
    container.style.position = 'relative';
    container.style.left = '0px';
    container.style.top = '0px';
    container.style.width = '100%';
    container.style.height = 'auto';
    // Ensure previously hidden slot containers become visible when moved to a sidebar
    container.style.display = 'block';
    
    menuGui.domElement.style.position = 'relative';
    menuGui.domElement.style.width = '100%';
    updateContentWidth();
}

// When the last menu leaves a rail, the rail can still hold a docked view, which is not
// in the menu list. The slot of the menu that leaves can still be in the rail at this time.
function railHoldsDockedView(sidebar, leavingMenu) {
    const leavingSlot = leavingMenu?.domElement?.parentElement;
    return !!sidebar && Array.from(sidebar.children).some(child => child !== leavingSlot && child.style.display !== 'none');
}

export function removeMenuFromLeftSidebar(menuGui) {
    const index = leftSidebarMenus.indexOf(menuGui);
    if (index !== -1) {
        leftSidebarMenus.splice(index, 1);
    }
    if (leftSidebarMenus.length === 0 && !railHoldsDockedView(leftSidebar, menuGui)) {
        hideLeftSidebar();
    } else updateContentWidth();
}

export function removeMenuFromRightSidebar(menuGui) {
    const index = rightSidebarMenus.indexOf(menuGui);
    if (index !== -1) {
        rightSidebarMenus.splice(index, 1);
    }
    if (rightSidebarMenus.length === 0 && !railHoldsDockedView(rightSidebar, menuGui)) {
        hideRightSidebar();
    } else updateContentWidth();
}

export function isInLeftSidebar(menuGui) {
    return leftSidebarMenus.includes(menuGui);
}

export function isInRightSidebar(menuGui) {
    return rightSidebarMenus.includes(menuGui);
}

// A detached panel can change its controls without changing its slot.
// Removing and adding the menu would reorder the rail and resize the views.
export function replaceSidebarMenu(previous, next) {
    for (const menus of [leftSidebarMenus, rightSidebarMenus, centerSidebarMenus]) {
        const index = menus.indexOf(previous);
        if (index !== -1) menus[index] = next;
    }
}

export function getLeftSidebar() {
    ensureSidebarsCreated();
    return leftSidebar;
}

export function getRightSidebar() {
    ensureSidebarsCreated();
    return rightSidebar;
}

export function getSidebarWidth() {
    return SIDEBAR_WIDTH;
}

export function getLeftSidebarMenuIndex(menuGui) {
    return leftSidebarMenus.indexOf(menuGui);
}

export function getRightSidebarMenuIndex(menuGui) {
    return rightSidebarMenus.indexOf(menuGui);
}

// ---- Center Sidebar ----

function updateCenterSidebarPosition() {
    if (!centerSidebar || !centerSidebarVisible) return;

    const content = document.getElementById("Content");
    if (!content) return;

    // Use offsetLeft/offsetWidth for correct positioning relative to body
    const contentLeft = content.offsetLeft;
    const contentWidth = content.offsetWidth;
    centerSidebar.style.left = (contentLeft + contentWidth * centerDividerFraction - SIDEBAR_WIDTH / 2) + 'px';
}

export function showCenterSidebar(dividerFraction) {
    ensureSidebarsCreated();
    if (dividerFraction !== undefined) {
        centerDividerFraction = dividerFraction;
    }
    if (centerSidebar && !centerSidebarVisible) {
        centerSidebar.style.display = 'block';
        centerSidebarVisible = true;
        updateCenterSidebarPosition();
        window.dispatchEvent(new Event('resize'));
    }
}

export function hideCenterSidebar() {
    if (centerSidebar && (centerSidebarVisible || centerSidebarSuspended)) {
        centerSidebar.style.display = 'none';
        centerSidebarVisible = false;
        centerSidebarSuspended = false;
        centerSidebarMenus = [];
        window.dispatchEvent(new Event('resize'));
    }
}

export function addMenuToCenterSidebar(menuGui, dividerFraction) {
    ensureSidebarsCreated();
    if (!centerSidebarVisible) {
        showCenterSidebar(dividerFraction);
    }

    if (!centerSidebarMenus.includes(menuGui)) {
        centerSidebarMenus.push(menuGui);
    }

    centerSidebar.appendChild(menuGui.domElement.parentElement);

    const container = menuGui.domElement.parentElement;
    container.style.position = 'relative';
    container.style.left = '0px';
    container.style.top = '0px';
    container.style.width = '100%';
    container.style.height = 'auto';
    container.style.display = 'block';

    menuGui.domElement.style.position = 'relative';
    menuGui.domElement.style.width = '100%';
}

export function removeMenuFromCenterSidebar(menuGui) {
    const index = centerSidebarMenus.indexOf(menuGui);
    if (index !== -1) {
        centerSidebarMenus.splice(index, 1);
    }
    if (centerSidebarMenus.length === 0) {
        hideCenterSidebar();
    }
}

export function isInCenterSidebar(menuGui) {
    return centerSidebarMenus.includes(menuGui);
}

export function getCenterSidebar() {
    ensureSidebarsCreated();
    return centerSidebar;
}

export function getCenterSidebarMenuIndex(menuGui) {
    return centerSidebarMenus.indexOf(menuGui);
}

export function getCenterSidebarAdjustment() {
    return {
        visible: centerSidebarVisible && centerSidebarMenus.some(gui => !gui._widgetHidden) && window.innerWidth > 760,
        dividerFraction: centerDividerFraction,
        sidebarWidthPx: SIDEBAR_WIDTH,
    };
}

export function suspendCenterSidebar() {
    if (!centerSidebarVisible) return;
    centerSidebar.style.display = 'none';
    centerSidebarVisible = false;
    centerSidebarSuspended = true;
    suspendedDividerFraction = centerDividerFraction;
    // Keep centerSidebarMenus intact for restoration
    // Defer resize so views that haven't updated yet in this cycle get correct state next frame
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
}

export function resumeCenterSidebar() {
    if (!centerSidebarSuspended || centerSidebarMenus.length === 0) return;
    centerSidebarSuspended = false;
    centerDividerFraction = suspendedDividerFraction;
    centerSidebar.style.display = 'block';
    centerSidebarVisible = true;
    updateCenterSidebarPosition();
    // Defer resize so views recalculate with restored center sidebar
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
}

export function isCenterSidebarSuspended() {
    return centerSidebarSuspended;
}
