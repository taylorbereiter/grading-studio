// Which download the marking screen has open in this tab (set by mark/open.js), so a screen that doesn't load the marking code,
// such as Library > Examples, can tell whether "Make again from the paper" can be offered. The Drive sync and the linked folder
// read it too. Drive can merge student records into the open paper once
// any edit and save in progress have finished (whole/live-work.js).
let id = null, held = null, flush = null;
export const setOpenWork = (v, batch) => { id = v || null; held = id && batch ? batch : null; };
export const openWork = () => id;
export const openHold = () => held;
export const setOpenFlush = f => { flush = f; };
export const flushOpen = () => (id && flush ? flush() : Promise.resolve());
