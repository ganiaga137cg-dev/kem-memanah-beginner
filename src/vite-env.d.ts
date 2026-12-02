/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_ADMIN_LOGIN_EMAIL: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
