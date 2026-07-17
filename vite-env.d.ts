/// <reference types="vite/client" />

declare module "*.vue" {
    import type { DefineComponent } from "vue";

    const component: DefineComponent<Record<string, never>, Record<string, never>, any>;
    export default component;
}

// Declare modules for Vite-specific import types
declare module '*?worker' {
    const workerConstructor: new () => Worker;
    export default workerConstructor;
  }
  
  declare module '*?url' {
    const url: string;
    export default url;
  }
