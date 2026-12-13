// Small shared browser helpers.

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export const byId = (id) => document.getElementById(id);
