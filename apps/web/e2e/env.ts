/** Fixed ports and keys of the throwaway end-to-end stack (the container is isolated, nothing is published). */
export const WEB_PORT = 3100;
export const API_PORT = 3101;
export const WEB_URL = `http://127.0.0.1:${String(WEB_PORT)}`;
export const API_URL = `http://127.0.0.1:${String(API_PORT)}`;
export const PROVIDER_KEY = 'e2e-provider-key-0123456789abcdef';
export const DB_NAME_FILE = 'e2e/.db-name';
