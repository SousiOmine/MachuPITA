declare module "fontkit" {
  // fontkit 3.0.0 は型定義を同梱していないため、使う関数だけを宣言する。
  export function create(source: Uint8Array): Promise<any>;
  export function openSync(path: string): any;
  const fontkit: {
    create: typeof create;
    openSync: typeof openSync;
  };
  export default fontkit;
}
