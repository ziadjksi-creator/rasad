/** True only in the phone build (`vite build --mode mobile`); the web build is unaffected. */
export const IS_MOBILE_APP: boolean = import.meta.env.MODE === 'mobile';
