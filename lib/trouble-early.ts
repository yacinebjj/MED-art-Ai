/**
 * A phone too old for one of our files shows a white page, and the app cannot
 * say so: it never ran. This line of <head> (app/layout.tsx) says it in its
 * place (app/api/trouble/route.ts), once. As soon as the app is there
 * (components/pwa/TroubleWatch.tsx), it has nothing left to do.
 *
 * Errors of React itself are left out: what it repairs while it takes over the
 * page is not a page that did not start.
 */
export const EARLY_TROUBLE_SCRIPT = `(function(){var w=window,said;
w.addEventListener('error',function(e){var f=/\\/_next\\/static\\/chunks\\/(.+)/.exec(e.filename||'');
if(!f||said||w.medartStarted||/React error/.test(e.message)||!navigator.sendBeacon)return;said=true;
navigator.sendBeacon('/api/trouble',JSON.stringify({kind:'NotStarted',page:location.pathname,file:f[1],position:e.lineno+':'+e.colno,release:document.documentElement.dataset.release}));
});})();`;
