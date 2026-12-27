/* Cronoff (made by yehon106): runner for shared code. vercel.json sends this file with its own Content-Security-Policy,
   so the browser itself refuses import() and importScripts() from other hosts. It only starts the runner built by app.js. */
onmessage = (e) => {
  const u = e.data && e.data.cronoffBoot;
  if (typeof u !== "string" || !u.startsWith("blob:")) return;
  onmessage = null;
  importScripts(u);
};
