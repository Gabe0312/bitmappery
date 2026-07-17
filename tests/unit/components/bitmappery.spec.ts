import { afterEach, describe, expect, it, vi } from "vitest";
import { mockZCanvas } from "../mocks";

mockZCanvas();

import BitMappery from "@/bitmappery.vue";

const component = BitMappery as any;
const { computed, methods } = component;

describe( "BitMappery panel resizing", () => {
    afterEach(() => {
        document.body.classList.remove( "panel-resizing" );
        document.body.classList.remove( "panels-width-resizing" );
        localStorage.clear();
        vi.restoreAllMocks();
    });

    it( "should apply the selected height as both height and flex basis", () => {
        expect( computed.toolOptionsPanelStyle.call({
            desktopLayout: true,
            toolOptionsOpened: true,
            displayedToolOptionsHeight: 280,
        })).toEqual({
            height: "280px",
            flexBasis: "280px",
        });

        expect( computed.toolOptionsPanelStyle.call({
            desktopLayout: true,
            toolOptionsOpened: false,
            displayedToolOptionsHeight: 280,
        })).toEqual({});

        expect( computed.toolOptionsPanelStyle.call({
            desktopLayout: false,
            toolOptionsOpened: true,
            displayedToolOptionsHeight: 280,
        })).toEqual({});
    });

    it( "should apply the selected sidebar width on desktop only", () => {
        expect( computed.panelsStyle.call({
            desktopLayout: true,
            displayedPanelsWidth: 360,
            openedPanels: [ "TO", "PL" ],
            sidebarHidden: false,
        })).toEqual({ width: "360px" });

        expect( computed.panelsStyle.call({
            desktopLayout: false,
            displayedPanelsWidth: 360,
            openedPanels: [ "TO", "PL" ],
            sidebarHidden: false,
        })).toEqual({});

        expect( computed.panelsStyle.call({
            desktopLayout: true,
            displayedPanelsWidth: 360,
            openedPanels: [ "TO", "PL" ],
            sidebarHidden: true,
        })).toEqual({ width: "12px" });
    });

    it( "should resize within the available panel bounds", () => {
        const toolPanel = {
            getBoundingClientRect: () => ({ height: 220 }),
        };
        const panels = {
            getBoundingClientRect: () => ({ height: 600 }),
        };
        const handle = {
            previousElementSibling: toolPanel,
            parentElement: panels,
        };
        const context: any = {
            panelResize: null,
            toolOptionsHeight: 220,
            resizePanel: methods.resizePanel,
            stopPanelResize: methods.stopPanelResize,
        };
        context.removePanelResizeListeners = methods.removePanelResizeListeners.bind( context );

        const preventDefault = vi.fn();
        methods.startPanelResize.call( context, {
            button: 0,
            currentTarget: handle,
            pointerId: 7,
            clientY: 200,
            preventDefault,
        });

        expect( preventDefault ).toHaveBeenCalledOnce();
        expect( document.body.classList.contains( "panel-resizing" )).toBe( true );
        expect( context.panelResize ).toEqual({
            pointerId: 7,
            startY: 200,
            startHeight: 220,
            maxHeight: 472,
        });

        methods.resizePanel.call( context, { pointerId: 7, clientY: 400 });
        expect( context.toolOptionsHeight ).toBe( 420 );

        methods.resizePanel.call( context, { pointerId: 7, clientY: 1000 });
        expect( context.toolOptionsHeight ).toBe( 472 );

        methods.resizePanel.call( context, { pointerId: 7, clientY: -100 });
        expect( context.toolOptionsHeight ).toBe( 100 );

        methods.stopPanelResize.call( context, { pointerId: 7 });
        expect( context.panelResize ).toBeNull();
        expect( document.body.classList.contains( "panel-resizing" )).toBe( false );
        expect( localStorage.getItem( "bitmappery.toolOptionsHeight" )).toBe( "100" );
    });

    it( "should resize the sidebar while preserving editor space", () => {
        const toolbox = {
            getBoundingClientRect: () => ({ width: 94 }),
        };
        const main = {
            getBoundingClientRect: () => ({ width: 1000 }),
            querySelector: () => toolbox,
        };
        const panels = {
            getBoundingClientRect: () => ({ width: 320 }),
            parentElement: main,
        };
        const handle = { parentElement: panels };
        const context: any = {
            panelsWidth: 320,
            panelsWidthResize: null,
            resizePanelsWidth: methods.resizePanelsWidth,
            stopPanelsWidthResize: methods.stopPanelsWidthResize,
        };
        context.removePanelsWidthResizeListeners = methods.removePanelsWidthResizeListeners.bind( context );

        const preventDefault = vi.fn();
        methods.startPanelsWidthResize.call( context, {
            button: 0,
            currentTarget: handle,
            pointerId: 8,
            clientX: 900,
            preventDefault,
        });

        expect( preventDefault ).toHaveBeenCalledOnce();
        expect( context.panelsWidthResize ).toEqual({
            pointerId: 8,
            startX: 900,
            startWidth: 320,
            maxWidth: 600,
            moved: false,
        });

        methods.resizePanelsWidth.call( context, { pointerId: 8, clientX: 800 });
        expect( context.panelsWidth ).toBe( 420 );

        methods.resizePanelsWidth.call( context, { pointerId: 8, clientX: 0 });
        expect( context.panelsWidth ).toBe( 600 );

        methods.resizePanelsWidth.call( context, { pointerId: 8, clientX: 1100 });
        expect( context.panelsWidth ).toBe( 240 );

        methods.stopPanelsWidthResize.call( context, { pointerId: 8 });
        expect( context.panelsWidthResize ).toBeNull();
        expect( localStorage.getItem( "bitmappery.panelsWidth" )).toBe( "240" );
        expect( localStorage.getItem( "bitmappery.sidebarHidden" )).toBe( "false" );
    });

    it( "should hide and restore the sidebar when its vertical grip is clicked", () => {
        const toolbox = { getBoundingClientRect: () => ({ width: 94 }) };
        const main = {
            getBoundingClientRect: () => ({ width: 1000 }),
            querySelector: () => toolbox,
        };
        const panels = {
            getBoundingClientRect: () => ({ width: 320 }),
            parentElement: main,
        };
        const handle = { parentElement: panels };
        const context: any = {
            displayedPanelsWidth: 320,
            panelsWidth: 320,
            panelsWidthResize: null,
            sidebarHidden: false,
            resizePanelsWidth: methods.resizePanelsWidth,
            stopPanelsWidthResize: methods.stopPanelsWidthResize,
        };
        context.removePanelsWidthResizeListeners = methods.removePanelsWidthResizeListeners.bind( context );
        context.toggleSidebar = methods.toggleSidebar.bind( context );

        methods.startPanelsWidthResize.call( context, {
            button: 0,
            currentTarget: handle,
            pointerId: 9,
            clientX: 900,
            preventDefault: vi.fn(),
        });
        methods.stopPanelsWidthResize.call( context, { pointerId: 9 });

        expect( context.sidebarHidden ).toBe( true );
        expect( localStorage.getItem( "bitmappery.sidebarHidden" )).toBe( "true" );

        methods.startPanelsWidthResize.call( context, {
            button: 0,
            currentTarget: handle,
            pointerId: 10,
            clientX: 900,
            preventDefault: vi.fn(),
        });
        methods.stopPanelsWidthResize.call( context, { pointerId: 10 });

        expect( context.sidebarHidden ).toBe( false );
        expect( localStorage.getItem( "bitmappery.sidebarHidden" )).toBe( "false" );
    });

    it( "should resize both separators from the keyboard", () => {
        const preventHeightDefault = vi.fn();
        const heightContext: any = {
            displayedToolOptionsHeight: 220,
            toolOptionsHeight: 220,
            toolOptionsMaxHeight: 500,
        };
        methods.resizePanelWithKeyboard.call( heightContext, {
            key: "ArrowDown",
            shiftKey: false,
            preventDefault: preventHeightDefault,
        });
        expect( heightContext.toolOptionsHeight ).toBe( 230 );
        expect( preventHeightDefault ).toHaveBeenCalledOnce();

        const preventWidthDefault = vi.fn();
        const widthContext: any = {
            displayedPanelsWidth: 320,
            panelsWidth: 320,
            panelsMaxWidth: 600,
        };
        methods.resizePanelsWidthWithKeyboard.call( widthContext, {
            key: "ArrowLeft",
            shiftKey: true,
            preventDefault: preventWidthDefault,
        });
        expect( widthContext.panelsWidth ).toBe( 370 );
        expect( preventWidthDefault ).toHaveBeenCalledOnce();
    });
});
