/** Remembers a small choice on this device. When there is no room left it is forgotten, and what was being done goes on. */
export function keep(key: string, value: string, where: Storage = localStorage) { try { where.setItem(key, value); } catch { /* full */ } }
