/**
 * The MIT License (MIT)
 *
 * Igor Zinken 2020-2026 - https://www.igorski.nl
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of
 * this software and associated documentation files (the "Software"), to deal in
 * the Software without restriction, including without limitation the rights to
 * use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
 * the Software, and to permit persons to whom the Software is furnished to do so,
 * subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
 * FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
 * COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
 * IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
 * CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */
<template>
    <div id="app" ref="app">
        <header-menu
            @rescale="scaleContainer"
            :sidebar-hidden="sidebarHidden"
            @toggle-sidebar="toggleSidebar"
        />
        <section class="main">
            <toolbox
                ref="toolbox"
                class="toolbox"
                :class="{ 'collapsed': !toolboxOpened }"
            />
            <div
                class="document-container"
                :style="{ 'width': docWidth }"
            >
                <component :is="documentCanvas" ref="documentCanvas" />
            </div>
            <div
                ref="panels"
                class="panels"
                :class="{
                    'collapsed': !openedPanels.length,
                    'sidebar-hidden': desktopLayout && sidebarHidden,
                }"
                :style="panelsStyle"
            >
                <button
                    type="button"
                    v-show="desktopLayout && openedPanels.length"
                    class="panels-width-resizer"
                    :class="{ 'is-resizing': !!panelsWidthResize }"
                    role="separator"
                    tabindex="0"
                    :aria-label="sidebarHidden ? 'Show editor sidebar' : 'Resize or hide editor sidebar'"
                    :title="sidebarHidden ? 'Show sidebar' : 'Drag to resize; click to hide'"
                    aria-orientation="vertical"
                    aria-valuemin="240"
                    :aria-valuemax="panelsMaxWidth"
                    :aria-valuenow="displayedPanelsWidth"
                    @keydown="resizePanelsWidthWithKeyboard"
                    @pointerdown="startPanelsWidthResize"
                ></button>
                <tool-options-panel
                    v-show="!desktopLayout || !sidebarHidden"
                    class="tool-options-panel"
                    :style="toolOptionsPanelStyle"
                />
                <div
                    v-show="desktopLayout && !sidebarHidden && toolOptionsOpened"
                    class="panel-resizer"
                    :class="{ 'is-resizing': !!panelResize }"
                    role="separator"
                    tabindex="0"
                    aria-label="Resize tool options panel"
                    aria-orientation="horizontal"
                    aria-valuemin="100"
                    :aria-valuemax="toolOptionsMaxHeight"
                    :aria-valuenow="displayedToolOptionsHeight"
                    @keydown="resizePanelWithKeyboard"
                    @pointerdown="startPanelResize"
                ></div>
                <layer-panel
                    v-show="!desktopLayout || !sidebarHidden"
                    class="layer-panel"
                />
            </div>
        </section>
        <!-- dialog window used for information messages, alerts and confirmations -->
        <dialog-window
            v-if="dialog"
            :type="dialog.type"
            :title="dialog.title"
            :message="dialog.message"
            :link="dialog.link"
            :confirm-handler="dialog.confirm"
            :cancel-handler="dialog.cancel"
        />
        <!-- overlays -->
        <div v-if="blindActive" class="blind">
            <component
                :is="activeModal"
                @close="closeModal()"
            />
        </div>
        <loader v-if="showLoader" />
        <!-- notifications -->
        <notifications />
    </div>
</template>

<script lang="ts">
import { PANEL_TOOL_OPTIONS } from "@/definitions/panel-types";
import { type Component, defineAsyncComponent } from "vue";
import { mapState, mapGetters, mapMutations, mapActions } from "vuex";
import HeaderMenu from "@/components/menus/header-menu/header-menu.vue";
import ToolOptionsPanel from "@/components/tool-options-panel/tool-options-panel.vue";
import LayerPanel from "@/components/layer-panel/layer-panel.vue";
import Toolbox from "@/components/toolbox/toolbox.vue";
import DialogWindow from "@/components/dialog-window/dialog-window.vue";
import Notifications from "@/components/notifications/notifications.vue";
import Loader from "@/components/loader/loader.vue";
import type { Document } from "@/model/types/document";
import { isPixelArt } from "@/definitions/editor-properties";
import ToolTypes from "@/definitions/tool-types";
import DocumentFactory from "@/model/factories/document-factory";
import { isMobile } from "@/utils/environment-util";
import { loadImageFiles } from "@/services/file-loader-queue";
import { renderState } from "@/services/render-service";
import ImageToDocumentManager from "@/mixins/image-to-document-manager";
import { readClipboardFiles, readDroppedFiles } from "@/utils/file-util";
import { truncate } from "@/utils/string-util";
import {
    CREATE_DOCUMENT, RESIZE_DOCUMENT, SAVE_DOCUMENT, EXPORT_WINDOW,
    DROPBOX_FILE_SELECTOR, GOOGLE_DRIVE_FILE_SELECTOR, AWS_S3_FILE_SELECTOR,
    ADD_LAYER, LOAD_SELECTION, SAVE_SELECTION, PREFERENCES, RESIZE_CANVAS,
    GRID_TO_LAYERS, STROKE_SELECTION, ANIMATION_PREVIEW, DOCUMENT_PROPERTIES,
} from "@/definitions/modal-windows";

let lastDocumentId: string | undefined;

const MIN_TOOL_OPTIONS_HEIGHT = 100;
const MIN_LAYER_PANEL_HEIGHT = 120;
const PANEL_RESIZER_HEIGHT = 8;
const MIN_PANELS_WIDTH = 240;
const MAX_PANELS_WIDTH = 600;
const MIN_DOCUMENT_WIDTH = 240;
const DESKTOP_LAYOUT_OVERHEAD = 110;
const MOBILE_WIDTH = 640;
const TOOL_OPTIONS_HEIGHT_STORAGE_KEY = "bitmappery.toolOptionsHeight";
const PANELS_WIDTH_STORAGE_KEY = "bitmappery.panelsWidth";
const SIDEBAR_HIDDEN_STORAGE_KEY = "bitmappery.sidebarHidden";
const HIDDEN_SIDEBAR_WIDTH = 0;
const CLICK_DRAG_THRESHOLD = 4;

const clamp = ( value: number, min: number, max: number ): number => Math.min( Math.max( value, min ), max );

function getStoredPanelSize( key: string, fallback: number ): number {
    try {
        const value = Number( localStorage.getItem( key ));
        return Number.isFinite( value ) && value > 0 ? value : fallback;
    } catch {
        return fallback;
    }
}

function storePanelSize( key: string, value: number ): void {
    try {
        localStorage.setItem( key, `${Math.round( value )}` );
    } catch {
        // Storage can be unavailable in private browsing modes; resizing should still work for the session.
    }
}

function getStoredBoolean( key: string, fallback: boolean ): boolean {
    try {
        const value = localStorage.getItem( key );
        return value === null ? fallback : value === "true";
    } catch {
        return fallback;
    }
}

function storeBoolean( key: string, value: boolean ): void {
    try {
        localStorage.setItem( key, `${value}` );
    } catch {
        // Storage can be unavailable in private browsing modes.
    }
}

// wrapper for loading dynamic components with custom loading states
type IAsyncComponent = { component: Promise<Component>};
function asyncComponent( _key: string, importFn: () => Promise<any> ): IAsyncComponent {
    return defineAsyncComponent({
        loader: async () => {
            try {
                const component = await importFn();
                return component;
            } catch ( e ) {
                // @ts-expect-error 'import.meta' property not allowed, not an issue Vite takes care of it
                if ( import.meta.env.MODE !== "production" ) {
                    console.error( e );
                }
            }
        }
    });
}

export default {
    mixins: [ ImageToDocumentManager ],
    components: {
        HeaderMenu,
        DialogWindow,
        Loader,
        Notifications,
        ToolOptionsPanel,
        LayerPanel,
        Toolbox,
    },
    data: () => ({
        docWidth: "100%",
        toolOptionsHeight: 220,
        panelsWidth: 320,
        sidebarHidden: false,
        panelResize: null as null | {
            pointerId: number;
            startY: number;
            startHeight: number;
            maxHeight: number;
        },
        panelsWidthResize: null as null | {
            pointerId: number;
            startX: number;
            startWidth: number;
            maxWidth: number;
            moved: boolean;
        },
    }),
    computed: {
        ...mapState([
            "blindActive",
            "dialog",
            "modal",
            "openedPanels",
            "toolboxOpened",
            "windowSize",
        ]),
        ...mapGetters([
            "activeDocument",
            "antiAlias",
            "preferences",
            "isLoading",
        ]),
        documentCanvas(): IAsyncComponent {
            return asyncComponent( "dc", () => import( "@/components/document-canvas/document-canvas.vue" ));
        },
        activeModal(): IAsyncComponent | null {
            let loadFn: () => Promise<any>;
            switch ( this.modal ) {
                default:
                    return null;
                case CREATE_DOCUMENT:
                    loadFn = () => import( "@/components/file-menu/create-document-window/create-document-window.vue" );
                    break;
                case RESIZE_DOCUMENT:
                    loadFn = () => import( "@/components/resize-document-window/resize-document-window.vue" );
                    break;
                case SAVE_DOCUMENT:
                    loadFn = () => import( "@/components/file-menu/save-document/save-document.vue" );
                    break;
                case EXPORT_WINDOW:
                    loadFn = () => import( "@/components/file-menu/export-window/export-window.vue" );
                    break;
                case DROPBOX_FILE_SELECTOR:
                    loadFn = () => import( "@/components/cloud-file-selector/dropbox/dropbox-file-selector.vue" );
                    break;
                case GOOGLE_DRIVE_FILE_SELECTOR:
                    loadFn = () => import( "@/components/cloud-file-selector/google-drive/google-drive-file-selector.vue" );
                    break;
                case AWS_S3_FILE_SELECTOR:
                    loadFn = () => import( "@/components/cloud-file-selector/aws-s3/aws-s3-file-selector.vue" );
                    break;
                case ADD_LAYER:
                    loadFn = () => import( "@/components/new-layer-window/new-layer-window.vue" );
                    break;
                case LOAD_SELECTION:
                    loadFn = () => import( "@/components/selection-menu/load-selection/load-selection.vue" );
                    break;
                case SAVE_SELECTION:
                    loadFn = () => import( "@/components/selection-menu/save-selection/save-selection.vue" );
                    break;
                case PREFERENCES:
                    loadFn = () => import( "@/components/preferences-window/preferences-window.vue" );
                    break;
                case RESIZE_CANVAS:
                    loadFn = () => import( "@/components/resize-canvas-window/resize-canvas-window.vue" );
                    break;
                case GRID_TO_LAYERS:
                    loadFn = () => import( "@/components/grid-to-layers-window/grid-to-layers-window.vue" );
                    break;
                case STROKE_SELECTION:
                    loadFn = () => import( "@/components/stroke-selection-window/stroke-selection-window.vue" );
                    break;
                case ANIMATION_PREVIEW:
                    loadFn = () => import( "@/components/timeline-panel/animation-preview/animation-preview-window.vue" );
                    break;
                case DOCUMENT_PROPERTIES:
                    loadFn = () => import( "@/components/document-properties-window/document-properties-window.vue" );
                    break;
            }
            return asyncComponent( "mw", loadFn );
        },
        showLoader(): boolean {
            return this.isLoading || renderState.pending > 0;
        },

        toolOptionsOpened(): boolean {
            return this.openedPanels.includes( PANEL_TOOL_OPTIONS );
        },
        desktopLayout(): boolean {
            return this.windowSize.width > MOBILE_WIDTH;
        },
        toolOptionsMaxHeight(): number {
            return Math.max(
                MIN_TOOL_OPTIONS_HEIGHT,
                this.windowSize.height - DESKTOP_LAYOUT_OVERHEAD - MIN_LAYER_PANEL_HEIGHT - PANEL_RESIZER_HEIGHT,
            );
        },
        panelsMaxWidth(): number {
            return Math.max(
                MIN_PANELS_WIDTH,
                Math.min( MAX_PANELS_WIDTH, this.windowSize.width - DESKTOP_LAYOUT_OVERHEAD - MIN_DOCUMENT_WIDTH ),
            );
        },
        displayedToolOptionsHeight(): number {
            return clamp( this.toolOptionsHeight, MIN_TOOL_OPTIONS_HEIGHT, this.toolOptionsMaxHeight );
        },
        displayedPanelsWidth(): number {
            return clamp( this.panelsWidth, MIN_PANELS_WIDTH, this.panelsMaxWidth );
        },
        toolOptionsPanelStyle(): Record<string, string> {
            if ( !this.desktopLayout || this.sidebarHidden || !this.toolOptionsOpened ) {
                return {};
            }
            const height = `${this.displayedToolOptionsHeight}px`;
            return {
                height,
                flexBasis: height,
            };
        },
        panelsStyle(): Record<string, string> {
            if ( !this.desktopLayout ) {
                return {};
            }
            if ( this.sidebarHidden ) {
                return { width: `${HIDDEN_SIDEBAR_WIDTH}px` };
            }
            if ( !this.openedPanels.length ) {
                return {};
            }
            return { width: `${this.displayedPanelsWidth}px` };
        },
    },
    watch: {
        activeDocument( activeDocument: Document ): void {
            if ( !activeDocument?.layers ) {
                if ( isMobile() ) {
                    this.closeOpenedPanels();
                }
            } else {
                const { id } = activeDocument;
                if ( id !== lastDocumentId ) {
                    lastDocumentId = id;
                    const useAntiAlias = !isPixelArt( activeDocument );
                    if ( this.preferences.autoAlias && useAntiAlias !== this.antiAlias ) {
                        this.updateAntiAlias( useAntiAlias );
                        this.showNotification({
                            title: "",
                            message: this.$t( useAntiAlias ? "antiAliasingEnabled" : "antiAliasingDisabled" )
                        });
                    } else {
                        this.updateMeta({ smoothing: this.antiAlias });
                    }
                    this.registerDocument( activeDocument );
                }
            }
        },
        toolboxOpened(): void {
            this.$nextTick( this.scaleContainer );
        },
        openedPanels(): void {
            this.$nextTick( this.scaleContainer );
        },
        panelsWidth(): void {
            this.$nextTick( this.scaleContainer );
        },
        sidebarHidden(): void {
            this.$nextTick( this.scaleContainer );
        },
    },
    async created(): Promise<void> {
        await this.setupServices( this.$t );
        // no need to remove the below as we will require it throughout the application lifetime
        window.addEventListener( "resize", this.handleResize.bind( this ));
        this.$refs.app.addEventListener( "wheel", ( e: WheelEvent ) => {
            if ( e.ctrlKey ) {
                e.preventDefault(); e.stopPropagation(); // prevent zoom using touchpad
            }
        });
        // prepare adaptive view for mobile environment
        this.setToolboxOpened( true );
        if ( isMobile() ) {
            this.closeOpenedPanels();
        }
    },
    mounted(): void {
        this.restorePanelLayout();
        if ( import.meta.env.MODE === "production" ) {
            window.onbeforeunload = e => {
                if ( !!this.activeDocument ) {
                    e.preventDefault();
                    return this.$t( "warningUnload" );
                }
            };
        }

        // if File content is pasted or dragged into the application, parse and load image files within

        const loadFiles = async ({ images, documents, thirdParty, url }) => {
            const LOADING_KEY = `drop_${Date.now()}`;
            this.setLoading( LOADING_KEY );
            try {
                loadImageFiles( images, this.addLoadedFile.bind( this ));
                for ( const file of documents ) {
                    const document = await DocumentFactory.fromBlob( file );
                    this.addNewDocument( document );
                }
                await this.loadThirdPartyDocuments( thirdParty );
                if ( typeof url === "string" && url.length > 0 ) {
                    try {
                        const resource = await fetch( url );
                        loadImageFiles([ await resource.blob() ], this.addLoadedFile.bind( this ));
                    } catch {
                        this.openDialog({
                            type: "error",
                            message: this.$t( "corsError", { file: truncate( decodeURIComponent( url ).split( "/" ).at( -1 ), 40 ) })
                        });
                    }
                }
            } catch {
                // aren't these caught internally ?
            }
            this.unsetLoading( LOADING_KEY );
        };

        window.addEventListener( "paste", event => {
            loadFiles( readClipboardFiles( event?.clipboardData ));
        }, false );

        this.$el.addEventListener( "dragover", event => {
            event.stopPropagation();
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
        }, false );
        this.$el.addEventListener( "drop", event => {
            loadFiles( readDroppedFiles( event?.dataTransfer ));
            event.preventDefault();
            event.stopPropagation();
        }, false );
    },
    beforeUnmount(): void {
        this.removePanelResizeListeners();
        this.removePanelsWidthResizeListeners();
    },
    methods: {
        ...mapMutations([
            "addNewDocument",
            "closeModal",
            "closeOpenedPanels",
            "openDialog",
            "registerDocument",
            "setToolboxOpened",
            "setToolOptionValue",
            "setLoading",
            "setWindowSize",
            "unsetLoading",
            "updateMeta",
        ]),
        ...mapActions([
            "setupServices",
            "updateAntiAlias",
        ]),
        handleResize(): void {
            this.setWindowSize({ width: window.innerWidth, height: window.innerHeight });
            // prevent maximum zoom at previous small window size to lead to excessively large document canvas
            this.setToolOptionValue({ tool: ToolTypes.ZOOM, option: "level", value: 1 });
        },
        /**
         * Ensure the document container has optimal size. Ideally we'd like a pure
         * CSS solution, but the toolbox and options panel widths are dynamic (and
         * in both cases fixed), making flexbox cumbersome.
         */
        scaleContainer(): void {
            if ( isMobile() ) {
                return;
            }
            const toolboxWidth      = this.$refs.toolbox?.$el.clientWidth;
            const optionsPanelWidth = this.$refs.panels?.clientWidth;
            this.docWidth = `calc(100% - ${toolboxWidth + optionsPanelWidth + 16}px)`;
            this.$nextTick(() => this.$refs.documentCanvas?.calcIdealDimensions());
        },

        restorePanelLayout(): void {
            this.toolOptionsHeight = clamp(
                getStoredPanelSize( TOOL_OPTIONS_HEIGHT_STORAGE_KEY, this.toolOptionsHeight ),
                MIN_TOOL_OPTIONS_HEIGHT,
                this.toolOptionsMaxHeight,
            );
            this.panelsWidth = clamp(
                getStoredPanelSize( PANELS_WIDTH_STORAGE_KEY, this.panelsWidth ),
                MIN_PANELS_WIDTH,
                this.panelsMaxWidth,
            );
            this.sidebarHidden = getStoredBoolean( SIDEBAR_HIDDEN_STORAGE_KEY, false );
        },

        startPanelResize( event: PointerEvent ): void {
            if ( event.button !== 0 ) {
                return;
            }
            const handle = event.currentTarget as HTMLElement;
            const toolPanel = handle.previousElementSibling as HTMLElement;
            const panels = handle.parentElement as HTMLElement;
            const panelsHeight = panels.getBoundingClientRect().height;

            this.panelResize = {
                pointerId: event.pointerId,
                startY: event.clientY,
                startHeight: toolPanel.getBoundingClientRect().height,
                maxHeight: Math.max(
                    MIN_TOOL_OPTIONS_HEIGHT,
                    panelsHeight - MIN_LAYER_PANEL_HEIGHT - PANEL_RESIZER_HEIGHT,
                ),
            };

            window.addEventListener( "pointermove", this.resizePanel );
            window.addEventListener( "pointerup", this.stopPanelResize );
            window.addEventListener( "pointercancel", this.stopPanelResize );
            document.body.classList.add( "panel-resizing" );
            event.preventDefault();
        },

        resizePanel( event: PointerEvent ): void {
            if ( !this.panelResize || event.pointerId !== this.panelResize.pointerId ) {
                return;
            }
            const movement = event.clientY - this.panelResize.startY;
            const requestedHeight = this.panelResize.startHeight + movement;

            this.toolOptionsHeight = Math.min(
                Math.max( MIN_TOOL_OPTIONS_HEIGHT, requestedHeight ),
                this.panelResize.maxHeight,
            );
        },

        stopPanelResize( event: PointerEvent ): void {
            if ( !this.panelResize || event.pointerId !== this.panelResize.pointerId ) {
                return;
            }
            this.panelResize = null;
            storePanelSize( TOOL_OPTIONS_HEIGHT_STORAGE_KEY, this.toolOptionsHeight );
            this.removePanelResizeListeners();
        },

        resizePanelWithKeyboard( event: KeyboardEvent ): void {
            const step = event.shiftKey ? 50 : 10;
            let height = this.displayedToolOptionsHeight;

            switch ( event.key ) {
                default:
                    return;
                case "ArrowUp":
                    height -= step;
                    break;
                case "ArrowDown":
                    height += step;
                    break;
                case "Home":
                    height = MIN_TOOL_OPTIONS_HEIGHT;
                    break;
                case "End":
                    height = this.toolOptionsMaxHeight;
                    break;
            }
            this.toolOptionsHeight = clamp( height, MIN_TOOL_OPTIONS_HEIGHT, this.toolOptionsMaxHeight );
            storePanelSize( TOOL_OPTIONS_HEIGHT_STORAGE_KEY, this.toolOptionsHeight );
            event.preventDefault();
        },

        removePanelResizeListeners(): void {
            window.removeEventListener( "pointermove", this.resizePanel );
            window.removeEventListener( "pointerup", this.stopPanelResize );
            window.removeEventListener( "pointercancel", this.stopPanelResize );
            document.body.classList.remove( "panel-resizing" );
        },

        startPanelsWidthResize( event: PointerEvent ): void {
            if ( event.button !== 0 ) {
                return;
            }
            const handle = event.currentTarget as HTMLElement;
            const panels = handle.parentElement as HTMLElement;
            const main = panels.parentElement as HTMLElement;
            const toolbox = main.querySelector( ".toolbox" ) as HTMLElement;
            const availableWidth = main.getBoundingClientRect().width
                - toolbox.getBoundingClientRect().width
                - MIN_DOCUMENT_WIDTH
                - 16;

            this.panelsWidthResize = {
                pointerId: event.pointerId,
                startX: event.clientX,
                startWidth: this.sidebarHidden ? this.displayedPanelsWidth : panels.getBoundingClientRect().width,
                maxWidth: Math.max( MIN_PANELS_WIDTH, Math.min( MAX_PANELS_WIDTH, availableWidth )),
                moved: false,
            };

            window.addEventListener( "pointermove", this.resizePanelsWidth );
            window.addEventListener( "pointerup", this.stopPanelsWidthResize );
            window.addEventListener( "pointercancel", this.stopPanelsWidthResize );
            document.body.classList.add( "panels-width-resizing" );
            event.preventDefault();
        },

        resizePanelsWidth( event: PointerEvent ): void {
            if ( !this.panelsWidthResize || event.pointerId !== this.panelsWidthResize.pointerId ) {
                return;
            }
            const movement = this.panelsWidthResize.startX - event.clientX;
            if ( Math.abs( movement ) < CLICK_DRAG_THRESHOLD ) {
                return;
            }
            this.panelsWidthResize.moved = true;
            this.sidebarHidden = false;
            const requestedWidth = this.panelsWidthResize.startWidth + movement;
            this.panelsWidth = clamp( requestedWidth, MIN_PANELS_WIDTH, this.panelsWidthResize.maxWidth );
        },

        stopPanelsWidthResize( event: PointerEvent ): void {
            if ( !this.panelsWidthResize || event.pointerId !== this.panelsWidthResize.pointerId ) {
                return;
            }
            const wasClick = !this.panelsWidthResize.moved;
            this.panelsWidthResize = null;
            if ( wasClick ) {
                this.toggleSidebar();
            } else {
                storePanelSize( PANELS_WIDTH_STORAGE_KEY, this.panelsWidth );
                storeBoolean( SIDEBAR_HIDDEN_STORAGE_KEY, false );
            }
            this.removePanelsWidthResizeListeners();
        },

        toggleSidebar(): void {
            this.sidebarHidden = !this.sidebarHidden;
            storeBoolean( SIDEBAR_HIDDEN_STORAGE_KEY, this.sidebarHidden );
        },

        resizePanelsWidthWithKeyboard( event: KeyboardEvent ): void {
            const step = event.shiftKey ? 50 : 10;
            let width = this.displayedPanelsWidth;

            switch ( event.key ) {
                default:
                    return;
                case " ":
                case "Enter":
                    this.toggleSidebar();
                    event.preventDefault();
                    return;
                case "ArrowLeft":
                    width += step;
                    break;
                case "ArrowRight":
                    width -= step;
                    break;
                case "Home":
                    width = MIN_PANELS_WIDTH;
                    break;
                case "End":
                    width = this.panelsMaxWidth;
                    break;
            }
            this.sidebarHidden = false;
            storeBoolean( SIDEBAR_HIDDEN_STORAGE_KEY, false );
            this.panelsWidth = clamp( width, MIN_PANELS_WIDTH, this.panelsMaxWidth );
            storePanelSize( PANELS_WIDTH_STORAGE_KEY, this.panelsWidth );
            event.preventDefault();
        },

        removePanelsWidthResizeListeners(): void {
            window.removeEventListener( "pointermove", this.resizePanelsWidth );
            window.removeEventListener( "pointerup", this.stopPanelsWidthResize );
            window.removeEventListener( "pointercancel", this.stopPanelsWidthResize );
            document.body.classList.remove( "panels-width-resizing" );
        },
    }
};
</script>

<style lang="scss">
/**
 * note child components use scoped styling
 * here we set the global typography and layout styles
 * we expect to use throughout
 */
@use "sass:math";

@use "@/styles/_colors";
@use "@/styles/_global";
@use "@/styles/_mixins";
@use "@/styles/_variables";
@use "@/styles/panel";

#app {
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
    background-color: teal;
    height: 100%;
    font-size: 14px;
    @include mixins.noSelect();

    .main {
        @include mixins.boxSize();
        height: calc(100% - #{variables.$menu-height});
        position: relative;

        @include mixins.large() {
            padding: variables.$spacing-small;
        }
    }

    .blind {
        position: fixed;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background-color: rgba(0, 0, 0, 0.5);
        z-index: variables.$z-blind;
    }

    .document-container {
        width: 100%;
        margin: 0 variables.$spacing-small;
    }

    /* three column layout on tablet / desktops */

    @include mixins.large() {
        .toolbox,
        .document-container,
        .panels {
            display: inline-block;
            vertical-align: top;
        }
        .toolbox,
        .panels {
            &.collapsed {
                width: panel.$collapsed-panel-width;
                min-height: variables.$heading-height;

                .component__title {
                    display: none;
                }
                .component__header-button {
                    right: variables.$spacing-small;// !important;
                }
            }
        }
        .panels {
            display: inline-flex;
            flex-direction: column;
            position: relative;
            height: calc(100% - ( variables.$spacing-small + variables.$spacing-xsmall ));

            &:not(.collapsed):not(.sidebar-hidden) {
                min-width: 240px;
                max-width: 600px;
            }

            &.sidebar-hidden {
                min-width: 0;
                max-width: 0;
                overflow: visible;
                background-color: transparent;

                .panels-width-resizer {
                    left: 0;
                    width: 12px;
                    cursor: pointer;
                    background-color: colors.$color-bg-dark;
                    border: none;

                    &::after {
                        left: 5px;
                        background-color: colors.$color-1;
                    }
                }
            }
            
            .tool-options-panel {
                flex: 0 0 auto;
                min-height: 100px;
                overflow: hidden;

                &.collapsed {
                    min-height: auto;
                }
            }
            .layer-panel {
                flex: 1 1 0;
                min-height: 0;
                overflow: hidden;
                margin-top: 0;
            }
        }

        .toolbox {
            width: 94px;
        }
        .panels {
            width: 320px;
        }
        .panels-width-resizer {
            position: absolute;
            top: 0;
            bottom: 0;
            left: -5px;
            width: 10px;
            cursor: col-resize;
            touch-action: none;
            user-select: none;
            z-index: 2;

            &::after {
                content: "";
                position: absolute;
                top: 0;
                bottom: 0;
                left: 4px;
                width: 2px;
                background-color: colors.$color-lines-dark;
                transition: background-color 150ms ease;
            }

            &:hover::after,
            &:active::after,
            &.is-resizing::after,
            &:focus-visible::after {
                background-color: colors.$color-1;
            }

            &:focus-visible {
                outline: 2px solid colors.$color-1;
                outline-offset: -2px;
            }
        }
        .panel-resizer {
            flex: 0 0 8px;
            position: relative;
            width: 100%;
            height: 8px;
            min-height: 8px;
            cursor: row-resize;
            touch-action: none;
            user-select: none;
            background-color: colors.$color-lines-dark;
            transition: background-color 150ms ease;

            &::after {
                content: "";
                position: absolute;
                top: 3px;
                left: 50%;
                width: 40px;
                height: 2px;
                border-radius: 1px;
                background-color: colors.$color-lines;
                transform: translateX(-50%);
            }

            &:hover,
            &:active,
            &.is-resizing,
            &:focus-visible {
                background-color: colors.$color-1;
            }

            &:focus-visible {
                outline: 2px solid colors.$color-1;
                outline-offset: -2px;
            }
        }
    }

    /* three row layout on phones */

    @include mixins.mobile() {
        .toolbox {
            position: fixed;
            top: variables.$menu-height;
            width: 100%;
            height: variables.$menu-height;
        }
        .panels {
            position: fixed;
            width: 100%;
            min-width: 0 !important;
            max-width: none !important;
            max-height: 50%;
            bottom: 0;
            overflow-y: scroll;
            border-top: 1px solid colors.$color-bg;

            &.collapsed {
                height: variables.$menu-height;
            }

            .tool-options-panel {
                z-index: 1;
            }

            .layer-panel {
                z-index: 2;
            }
        }
        .document-container {
            position: fixed;
            top: variables.$menu-height * 2;
            width: 100%;
            height: calc(100% - #{variables.$menu-height * 3 });
            margin: 0;
        }
        .panel-resizer,
        .panels-width-resizer {
            display: none;
        }
    }
}

body.panel-resizing,
body.panels-width-resizing {
    user-select: none !important;
}

body.panel-resizing {
    cursor: row-resize !important;
}

body.panels-width-resizing {
    cursor: col-resize !important;
}
</style>
