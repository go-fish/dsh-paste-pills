/**
 * dsh-paste-pills — Client half.
 *
 * One rail for everything the user pastes into a composer. The shipped
 * attachment presentation (a 64px image thumbnail beside a 240px file card,
 * with long text left as raw editor text) is replaced by a single block shape:
 * a fixed-size media square, a name line, a meta line, one hover-only ✕.
 *
 * Three sources feed that rail:
 *   1. images and screenshots — the composer's own image attachments;
 *   2. files and videos — the composer's own file attachments;
 *   3. long pasted text — intercepted here, turned into a text/plain File so
 *      it travels the same attachment pipeline (the model receives a readable
 *      saved path instead of a wall of draft text).
 *
 * The rail keeps the composer's contract: adding goes through `onAddFiles`,
 * removal through `onRemoveAttachment`, retry through `onRetryFile`, and the
 * draft prompt may be attachment-only, so a text block sends on its own.
 */
window.__ModuleLoader__.load({
  id: 'dsh-paste-pills',
  factory(require) {
    const React = require('react')
    let createPortal = null
    try {
      // react-dom is part of the shell's frozen module table.
      createPortal = require('react-dom').createPortal
    } catch {
      createPortal = null
    }
    const h = React.createElement
    const { useCallback, useEffect, useMemo, useRef, useState } = React

    /** Marks every element this plugin renders, so its own gestures can be scoped. */
    const ATTR = 'data-paste-hub'
    /**
     * Every pasted text becomes a chip (the user's rule overrides the earlier
     * long-paste threshold): one character is enough. A single-character floor
     * also keeps ordinary typing out, because typing goes through the editor,
     * not the clipboard.
     */
    const DEFAULTS = { minChars: 1, minLines: 1 }

    const CSS = `
[${ATTR}="rail"]{display:flex;flex-wrap:wrap;align-items:center;gap:6px;box-sizing:border-box;width:100%;min-width:0;padding:2px 10px 8px}
[${ATTR}="chip"]{position:relative;display:inline-flex;align-items:center;flex:0 1 auto;max-width:min(280px,100%);height:28px;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-brand-primary,#2b7fff) 9%,transparent);color:var(--dsw-alias-label-primary,inherit);transition:background-color .15s ease}
[${ATTR}="chip"]:hover{background:color-mix(in srgb,var(--dsw-alias-brand-primary,#2b7fff) 16%,transparent)}
[${ATTR}="chip"][data-state="error"]{background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#e5484d) 12%,transparent)}
[${ATTR}="chipbtn"]{display:inline-flex;align-items:center;gap:6px;min-width:0;height:100%;margin:0;padding:0 10px 0 7px;border:0;border-radius:999px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
[${ATTR}="chipbtn"]:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#2b7fff);outline-offset:1px}
[${ATTR}="icon"]{position:relative;display:inline-flex;align-items:center;justify-content:center;flex:none;width:16px;height:16px;overflow:hidden;border-radius:4px;color:var(--dsw-alias-brand-primary,#2b7fff)}
[${ATTR}="icon"] img,[${ATTR}="icon"] video{width:100%;height:100%;object-fit:cover;display:block;pointer-events:none}
[${ATTR}="icon"] svg{width:16px;height:16px;display:block}
[${ATTR}="play"]{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.34);color:#fff}
[${ATTR}="play"] svg{width:9px;height:9px}
[${ATTR}="label"]{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-size:13px;font-weight:400;line-height:20px;min-width:0}
[${ATTR}="chip"][data-state="uploading"] [${ATTR}="label"]{color:var(--dsw-alias-label-secondary,rgba(128,128,128,.9))}
[${ATTR}="chip"][data-state="error"] [${ATTR}="label"]{color:var(--dsw-alias-state-error-primary,#e5484d)}
[${ATTR}="x"]{display:inline-flex;align-items:center;justify-content:center;flex:none;width:18px;height:18px;margin:0 5px 0 -2px;padding:0;border:0;border-radius:50%;background:transparent;color:var(--dsw-alias-label-secondary,inherit);cursor:pointer;opacity:0;pointer-events:none;transition:opacity .15s ease}
[${ATTR}="x"]:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary,currentColor) 14%,transparent);color:var(--dsw-alias-label-primary,inherit)}
[${ATTR}="x"] svg{width:9px;height:9px}
[${ATTR}="chip"]:hover [${ATTR}="x"],[${ATTR}="chip"]:focus-within [${ATTR}="x"],[${ATTR}="x"]:focus-visible{opacity:1;pointer-events:auto}
@media (hover:none),(pointer:coarse){[${ATTR}="x"]{opacity:1;pointer-events:auto}}
/* Both chip kinds render as one pill: full radius, roomy sides, a vertical
   inset that reads as a tag without breaking the text line's rhythm. */
[data-composer-chip="paste-hub-text"],[data-composer-chip="paste-hub-media"]{display:inline-flex;align-items:center;gap:4px;box-sizing:border-box;max-width:240px;padding:1px 9px 1px 7px;border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1,rgba(128,128,128,.25)));border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-brand-primary,#2b7fff) 11%,transparent);color:var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary,#2b7fff));font-size:0.94em;line-height:1.55;vertical-align:baseline;cursor:pointer;transition:background-color .14s ease}
[data-composer-chip="paste-hub-text"]:hover,[data-composer-chip="paste-hub-media"]:hover{background:color-mix(in srgb,var(--dsw-alias-brand-primary,#2b7fff) 20%,transparent)}
/* Per-type pills: the stamp (data-paste-hub-kind) carries the type; the tint
   and the masked leading icon come from these rules. DSH's own generic chip
   glyph is hidden only once a stamp exists. */
[data-composer-chip][data-paste-hub-kind]{color:var(--paste-hub-kind-accent);border-color:color-mix(in srgb,var(--paste-hub-kind-accent) 45%,transparent);background:color-mix(in srgb,var(--paste-hub-kind-accent) 10%,transparent)}
[data-composer-chip][data-paste-hub-kind]:hover{background:color-mix(in srgb,var(--paste-hub-kind-accent) 20%,transparent)}
[data-composer-chip][data-paste-hub-kind] svg{display:none}
[data-composer-chip][data-paste-hub-kind]::before{content:"";flex:none;width:13px;height:13px;background-color:var(--paste-hub-kind-accent);-webkit-mask:var(--paste-hub-kind-icon) center/contain no-repeat;mask:var(--paste-hub-kind-icon) center/contain no-repeat}
[data-composer-chip][data-paste-hub-kind="link"]{--paste-hub-kind-accent:#2b7fff;--paste-hub-kind-icon:url("data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%2024%2024'%20fill='none'%20stroke='black'%20stroke-width='2'%20stroke-linecap='round'%20stroke-linejoin='round'%3E%3Cpath%20d='M10%2013a5%205%200%200%200%207.54.54l3-3a5%205%200%200%200-7.07-7.07l-1.72%201.71'/%3E%3Cpath%20d='M14%2011a5%205%200%200%200-7.54-.54l-3%203a5%205%200%200%200%207.07%207.07l1.71-1.71'/%3E%3C/svg%3E")}
[data-composer-chip][data-paste-hub-kind="text"]{--paste-hub-kind-accent:#7c5cff;--paste-hub-kind-icon:url("data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%2024%2024'%20fill='none'%20stroke='black'%20stroke-width='2'%20stroke-linecap='round'%20stroke-linejoin='round'%3E%3Cpath%20d='M14%202H6a2%202%200%200%200-2%202v16a2%202%200%200%200%202%202h12a2%202%200%200%200%202-2V8z'/%3E%3Cpath%20d='M14%202v6h6'/%3E%3Cpath%20d='M16%2013H8'/%3E%3Cpath%20d='M16%2017H8'/%3E%3Cpath%20d='M10%209H8'/%3E%3C/svg%3E")}
[data-composer-chip][data-paste-hub-kind="image"]{--paste-hub-kind-accent:#2fa84f;--paste-hub-kind-icon:url("data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%2024%2024'%20fill='none'%20stroke='black'%20stroke-width='2'%20stroke-linecap='round'%20stroke-linejoin='round'%3E%3Crect%20x='3'%20y='3'%20width='18'%20height='18'%20rx='2'/%3E%3Ccircle%20cx='8.5'%20cy='8.5'%20r='1.5'/%3E%3Cpath%20d='M21%2015l-5-5L5%2021'/%3E%3C/svg%3E")}
[data-composer-chip][data-paste-hub-kind="video"]{--paste-hub-kind-accent:#e67e22;--paste-hub-kind-icon:url("data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%2024%2024'%20fill='none'%20stroke='black'%20stroke-width='2'%20stroke-linecap='round'%20stroke-linejoin='round'%3E%3Cpath%20d='M23%207l-7%205%207%205V7z'/%3E%3Crect%20x='1'%20y='5'%20width='15'%20height='14'%20rx='2'/%3E%3C/svg%3E")}
[data-composer-chip][data-paste-hub-kind="audio"]{--paste-hub-kind-accent:#e0568c;--paste-hub-kind-icon:url("data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%2024%2024'%20fill='none'%20stroke='black'%20stroke-width='2'%20stroke-linecap='round'%20stroke-linejoin='round'%3E%3Cpath%20d='M9%2018V5l12-2v13'/%3E%3Ccircle%20cx='6'%20cy='18'%20r='3'/%3E%3Ccircle%20cx='18'%20cy='16'%20r='3'/%3E%3C/svg%3E")}
[data-composer-chip][data-paste-hub-kind="code"]{--paste-hub-kind-accent:#14b8a6;--paste-hub-kind-icon:url("data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%2024%2024'%20fill='none'%20stroke='black'%20stroke-width='2'%20stroke-linecap='round'%20stroke-linejoin='round'%3E%3Cpath%20d='M16%2018l6-6-6-6'/%3E%3Cpath%20d='M8%206l-6%206%206%206'/%3E%3C/svg%3E")}
[data-composer-chip][data-paste-hub-kind="file"]{--paste-hub-kind-accent:#8a8f98;--paste-hub-kind-icon:url("data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%2024%2024'%20fill='none'%20stroke='black'%20stroke-width='2'%20stroke-linecap='round'%20stroke-linejoin='round'%3E%3Cpath%20d='M14%202H6a2%202%200%200%200-2%202v16a2%202%200%200%200%202%202h12a2%202%200%200%200%202-2V8z'/%3E%3Cpath%20d='M14%202v6h6'/%3E%3C/svg%3E")}

/* The label truncates; the icon keeps its box. */
[data-composer-chip] > span{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
[data-composer-chip] svg{flex:none;width:14px;height:14px;align-self:center}
[${ATTR}="track"]{position:absolute;left:9px;right:24px;bottom:2px;height:2px;overflow:hidden;border-radius:1px;background:var(--dsw-specific-file-upload-track,rgba(128,128,128,.28))}
[${ATTR}="bar"]{display:block;height:100%;border-radius:inherit;background:var(--dsw-alias-brand-primary,#2b7fff);transition:width .2s ease}
[${ATTR}="bar"][data-indeterminate="1"]{width:35%!important;animation:paste-hub-slide 1.2s ease-in-out infinite alternate}
@keyframes paste-hub-slide{from{transform:translateX(-60%)}to{transform:translateX(220%)}}
[${ATTR}="overlay"]{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:32px;background:rgba(0,0,0,.32);pointer-events:none}
[${ATTR}="pop"]{position:fixed;z-index:2147483000;box-sizing:border-box;max-width:min(440px,90vw);padding:10px 12px;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.28));border-radius:12px;background:var(--dsw-alias-bg-base,#fff);box-shadow:0 12px 32px rgba(0,0,0,.22);color:var(--dsw-alias-label-primary,inherit);pointer-events:none;animation:paste-hub-fade .1s ease}
[${ATTR}="pophead"]{display:flex;align-items:baseline;gap:8px;min-width:0;margin-bottom:6px}
[${ATTR}="poptitle"]:empty{display:none}
[${ATTR}="pophead"]:has([${ATTR}="poptitle"]:empty){justify-content:flex-end;margin-bottom:4px}
[${ATTR}="poptitle"]{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;flex:1 1 auto;font-size:12px;font-weight:600}
[${ATTR}="popmeta"]{flex:none;font-size:11px;color:var(--dsw-alias-label-secondary,rgba(128,128,128,.9))}
[${ATTR}="popsnip"]{margin:0;overflow:hidden;max-height:190px;font-family:var(--dsw-font-family-mono,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:12px;line-height:1.6;white-space:pre-wrap;word-break:break-word;color:var(--dsw-alias-label-primary,inherit)}
[${ATTR}="popimg"]{display:block;max-width:100%;max-height:190px;border-radius:6px;object-fit:contain}
[${ATTR}="popthumb"]{display:block;width:100%;max-height:190px;border-radius:6px;object-fit:contain;background:rgba(128,128,128,.12)}
[${ATTR}="scrim"]{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;box-sizing:border-box;padding:6vh 5vw;background:rgba(0,0,0,.62);pointer-events:auto;animation:paste-hub-fade .12s ease}
@keyframes paste-hub-fade{from{opacity:0}to{opacity:1}}
[${ATTR}="panel"]{display:flex;flex-direction:column;box-sizing:border-box;max-width:min(880px,100%);max-height:88vh;padding:14px;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.28));border-radius:16px;background:var(--dsw-alias-bg-base,#1c1c1e);box-shadow:0 24px 64px rgba(0,0,0,.42);color:var(--dsw-alias-label-primary,#fff)}
[${ATTR}="panelhead"]{display:flex;align-items:center;gap:12px;min-width:0;padding:2px 4px 12px}
[${ATTR}="paneltitle"]{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;flex:1 1 auto;font-size:14px;font-weight:600}
[${ATTR}="panelmeta"]{flex:none;font-size:12px;color:var(--dsw-alias-label-secondary,rgba(255,255,255,.7))}
[${ATTR}="close"]{display:inline-flex;align-items:center;justify-content:center;flex:none;width:28px;height:28px;padding:0;border:0;border-radius:50%;background:rgba(128,128,128,.2);color:inherit;cursor:pointer}
[${ATTR}="close"] svg{width:13px;height:13px}
[${ATTR}="copy"],[${ATTR}="open"]{display:inline-flex;align-items:center;justify-content:center;flex:none;gap:5px;height:28px;padding:0 11px;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.3));border-radius:999px;background:transparent;color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:12px;cursor:pointer;transition:background-color .14s ease,border-color .14s ease}
[${ATTR}="copy"]:hover{background:rgba(128,128,128,.14);border-color:var(--dsw-alias-border-l2,rgba(128,128,128,.45))}
[${ATTR}="copy"]:focus-visible,[${ATTR}="open"]:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#2b7fff);outline-offset:1px}
[${ATTR}="copy"] svg,[${ATTR}="open"] svg{width:13px;height:13px;flex:none}
[${ATTR}="open"]{color:var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary,#2b7fff));border-color:color-mix(in srgb,var(--dsw-alias-brand-primary,#2b7fff) 35%,transparent);background:color-mix(in srgb,var(--dsw-alias-brand-primary,#2b7fff) 10%,transparent)}
[${ATTR}="open"]:hover{background:color-mix(in srgb,var(--dsw-alias-brand-primary,#2b7fff) 20%,transparent)}
[${ATTR}="copy"][data-state="done"]{color:var(--dsw-alias-state-success-primary,#2fa84f);border-color:currentColor}
[${ATTR}="copy"][data-state="failed"]{color:var(--dsw-alias-state-error-primary,#e5484d);border-color:currentColor}
[${ATTR}="media"]{display:block;max-width:100%;max-height:70vh;margin:0 auto;border-radius:12px;object-fit:contain;background:transparent}
[${ATTR}="text"]{overflow:auto;box-sizing:border-box;width:min(760px,82vw);max-height:66vh;margin:0;padding:14px 16px;border-radius:12px;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.12));color:inherit;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12.5px;line-height:1.65;white-space:pre-wrap;word-break:break-word;user-select:text}
[${ATTR}="sentimg"]{display:inline-block;max-width:220px;max-height:150px;margin:2px 3px;border-radius:8px;vertical-align:middle;object-fit:contain;cursor:pointer;background:rgba(128,128,128,.12)}
[${ATTR}="sentpill"]{display:inline-flex;align-items:center;gap:4px;box-sizing:border-box;max-width:240px;padding:1px 9px 1px 7px;border:1px solid color-mix(in srgb,currentColor 45%,transparent);border-radius:999px;background:color-mix(in srgb,currentColor 10%,transparent);font-size:.94em;line-height:1.55;vertical-align:baseline;cursor:pointer;transition:background-color .14s ease}
[${ATTR}="sentpill"]:hover{background:color-mix(in srgb,currentColor 20%,transparent)}
[${ATTR}="sentpill"]:focus-visible{outline:2px solid currentColor;outline-offset:1px}
[${ATTR}="sentpill"] svg{flex:none;width:13px;height:13px}
[${ATTR}="sentpill"] [${ATTR}="sentpilllabel"]{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
[${ATTR}="sentpill"][data-kind="text"]{color:#7c5cff}
[${ATTR}="sentpill"][data-kind="code"]{color:#14b8a6}
[${ATTR}="sentpill"][data-kind="link"]{color:#2b7fff}
[${ATTR}="sentpill"][data-kind="quote"]{color:#a16207}
[data-composer-card] [data-quote-preview]{display:inline-flex;align-items:center;gap:4px;box-sizing:border-box;max-width:240px;padding:1px 9px 1px 7px;border:1px solid color-mix(in srgb,#a16207 45%,transparent);border-radius:999px;background:color-mix(in srgb,#a16207 10%,transparent);color:#a16207;font-size:.94em;line-height:1.55;vertical-align:baseline;transition:background-color .14s ease}
[data-composer-card] [data-quote-preview]:hover{background:color-mix(in srgb,#a16207 20%,transparent)}
[data-composer-card] [data-quote-preview] svg{flex:none;width:13px;height:13px}
[data-composer-card] [data-quote-preview] [data-quote-preview-text]{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
[data-composer-card] [data-quote-preview] button{display:inline-flex;align-items:center;gap:3px;padding:0;border:0;background:transparent;color:inherit;font:inherit;cursor:pointer}
[${ATTR}="selbar"][${ATTR}-inline]{position:relative;left:auto;top:auto;z-index:auto}
[${ATTR}="selbar"]{position:fixed;z-index:2147483000;display:inline-flex;align-items:stretch;height:32px;padding:3px;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.28));border-radius:10px;background:var(--dsw-alias-bg-base,#fff);box-shadow:0 8px 24px rgba(0,0,0,.16),0 1px 4px rgba(0,0,0,.08)}
[${ATTR}="selbar"] [${ATTR}="selbtn"]{display:inline-flex;align-items:center;gap:5px;height:100%;padding:0 10px;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:12px;font-weight:500;cursor:pointer;transition:background-color .12s ease,color .12s ease}
[${ATTR}="selbar"] [${ATTR}="selbtn"]:hover{background:color-mix(in srgb,var(--dsw-alias-brand-primary,#2b7fff) 10%,transparent);color:var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary,#2b7fff))}
[${ATTR}="selbar"] [${ATTR}="selbtn"] svg{flex:none;width:13px;height:13px}
[${ATTR}="selbar"] [${ATTR}="selbtn"][data-state="done"]{color:var(--dsw-alias-state-success-primary,#2fa84f)}
[${ATTR}="selbar"] [${ATTR}="selbtn"][data-state="failed"]{color:var(--dsw-alias-state-error-primary,#e5484d)}
[${ATTR}="selbar"] [${ATTR}="seldiv"]{width:1px;align-self:stretch;margin:4px 2px;background:var(--dsw-alias-border-l1,rgba(128,128,128,.25))}
[${ATTR}="sentmarker"]{display:inline-flex;align-items:center;gap:4px;box-sizing:border-box;max-width:240px;padding:1px 9px 1px 7px;border:1px solid color-mix(in srgb,#2fa84f 45%,transparent);border-radius:999px;background:color-mix(in srgb,#2fa84f 10%,transparent);color:#2fa84f;font-size:.94em;line-height:1.55;vertical-align:baseline}
[${ATTR}="sentmarker"] svg{flex:none;width:13px;height:13px}
[${ATTR}="sentmarker"][data-paste-hub-clickable]{cursor:pointer;transition:background-color .14s ease}
[${ATTR}="sentmarker"][data-paste-hub-clickable]:hover{background:color-mix(in srgb,#2fa84f 22%,transparent)}
[${ATTR}="sentmarker"][data-paste-hub-clickable]:focus-visible{outline:2px solid #2fa84f;outline-offset:1px}
[${ATTR}="sentmarkerlabel"]{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
[${ATTR}="sentfile"]{display:inline-flex;align-items:center;gap:3px;padding:0 6px;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-brand-primary,#2b7fff) 11%,transparent);color:var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary,#2b7fff));font-size:.94em;vertical-align:baseline}
[${ATTR}="empty"]{padding:22px 12px;font-size:13px;color:var(--dsw-alias-label-secondary,rgba(128,128,128,.9));text-align:center}
[${ATTR}="droptitle"]{font-size:15px;font-weight:600;color:#fff}
[${ATTR}="droplimit"]{margin-top:6px;font-size:12px;color:rgba(255,255,255,.75)}
[${ATTR}="dropcard"]{display:flex;flex-direction:column;align-items:center;justify-content:center;box-sizing:border-box;min-width:280px;padding:28px 32px;border:2px dashed rgba(255,255,255,.5);border-radius:20px;background:rgba(0,0,0,.45);text-align:center}
@media (prefers-reduced-motion:reduce){[${ATTR}="bar"][data-indeterminate="1"]{animation:none}[${ATTR}="scrim"],[${ATTR}="pop"]{animation:none}}
`

    /** Inline glyphs; the plugin ships no icon assets for the rail. */
    const Glyph = {
      clipboard: () => h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' }, h('rect', { x: 6, y: 4, width: 12, height: 17, rx: 2 }), h('path', { d: 'M9 4.5V3.5h6v1' }), h('path', { d: 'M9 10h6M9 14h6M9 18h4' })),
      film: () => h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' }, h('rect', { x: 3, y: 5, width: 18, height: 14, rx: 2 }), h('path', { d: 'M10 9.5l5 2.5-5 2.5z' })),
      quote: () => h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' }, h('path', { d: 'M11 6H7a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1h3v1a4 4 0 0 1-4 4' }), h('path', { d: 'M20 6h-4a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1h3v1a4 4 0 0 1-4 4' })),
      doc: () => h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' }, h('path', { d: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z' }), h('path', { d: 'M14 3v5h5' })),
      sound: () => h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' }, h('path', { d: 'M11 5L6.5 9H3v6h3.5L11 19z' }), h('path', { d: 'M15.5 8.5a5 5 0 0 1 0 7' })),
      play: () => h('svg', { viewBox: '0 0 24 24', fill: 'currentColor' }, h('path', { d: 'M8 5.5v13l11-6.5z' })),
      close: () => h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round' }, h('path', { d: 'M6 6l12 12M18 6L6 18' })),
      copy: () => h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' }, h('rect', { x: 9, y: 9, width: 11, height: 11, rx: 2 }), h('path', { d: 'M5 15V5a2 2 0 0 1 2-2h8' })),
      doc: () => h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' }, h('path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }), h('path', { d: 'M14 2v6h6' }), h('path', { d: 'M16 13H8' }), h('path', { d: 'M16 17H8' })),
      code: () => h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' }, h('path', { d: 'M16 18l6-6-6-6' }), h('path', { d: 'M8 6l-6 6 6 6' })),
      link: () => h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' }, h('path', { d: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71' }), h('path', { d: 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71' })),
      image: () => h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' }, h('rect', { x: 3, y: 3, width: 18, height: 18, rx: 2 }), h('circle', { cx: 8.5, cy: 8.5, r: 1.5 }), h('path', { d: 'M21 15l-5-5L5 21' })),
      check: () => h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' }, h('path', { d: 'M4 12.5l5 5L20 6.5' })),
      open: () => h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' }, h('path', { d: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6' }), h('path', { d: 'M14 3h7v7' }), h('path', { d: 'M21 3l-9 9' })),
    }

    /** Localized copy; each entry falls back to the English literal. */
    const COPY = {
      zh: {
        rail: '粘贴内容',
        text: '粘贴内容',
        image: '图片',
        video: '视频',
        audio: '音频',
        file: '文件',
        chars: n => `${n} 字`,
        lines: n => `${n} 行`,
        remove: '从草稿移除',
        retry: '重试上传',
        uploading: '上传中…',
        failed: '上传失败',
        preview: '预览',
        closePreview: '关闭预览',
        copy: '复制',
        copyText: '复制全文',
        copyImage: '复制图片',
        copied: '已复制',
        openInBrowser: '浏览器打开',
        imageMarker: (n, name) => (n > 0 ? `[图${n}：${name}]` : `[图片：${name}]`),
        numberedLabel: (n, name) => `图${n} · ${name}`,
        clickToView: '点击查看大图',
        quoteSelection: '引用',
        copySource: '复制源码',
        pasteTextOpen: '粘贴文本',
        pasteCodeOpen: '粘贴代码',
        pasteLinkOpen: '链接',
        copyFailed: '复制失败',
        dropTitle: '松开以添加',
        dropLimit: (count, size) => `图片最多 ${count} 张、每张不超过 ${size}`,
        loading: '读取中…',
        loadFailed: '读取失败',
        lostBody: '这段粘贴内容已被清理，请重新粘贴后再发送',
        truncated: bytes => `内容过大，仅显示前 1 MB（全文 ${sizeText(bytes)}）`,
      },
      en: {
        rail: 'Pasted content',
        text: 'Pasted content',
        image: 'Image',
        video: 'Video',
        audio: 'Audio',
        file: 'File',
        chars: n => `${n} chars`,
        lines: n => `${n} lines`,
        remove: 'Remove from draft',
        retry: 'Retry upload',
        uploading: 'Uploading…',
        failed: 'Upload failed',
        preview: 'Preview',
        closePreview: 'Close preview',
        copy: 'Copy',
        copyText: 'Copy text',
        copyImage: 'Copy image',
        copied: 'Copied',
        openInBrowser: 'Open in browser',
        imageMarker: (n, name) => (n > 0 ? `[Image ${n}: ${name}]` : `[Image: ${name}]`),
        numberedLabel: (n, name) => `#${n} · ${name}`,
        clickToView: 'Click to view',
        quoteSelection: 'Quote',
        copySource: 'Copy source',
        pasteTextOpen: 'Paste text',
        pasteCodeOpen: 'Paste code',
        pasteLinkOpen: 'Link',
        copyFailed: 'Copy failed',
        dropTitle: 'Drop to add',
        dropLimit: (count, size) => `Up to ${count} images, ${size} each`,
        loading: 'Loading…',
        loadFailed: 'Could not read this file',
        lostBody: 'This pasted text was cleared; paste it again before sending',
        truncated: bytes => `Content too large; showing the first 1 MB (${sizeText(bytes)} total)`,
      },
    }

    /** Active language prefix ('zh', 'en', …) taken from `navigator.language`. */
    const language = (() => {
      try {
        const tag = String(navigator.language || 'en').toLowerCase()
        return tag.startsWith('zh') ? 'zh' : 'en'
      } catch {
        return 'en'
      }
    })()

    /** @param {keyof typeof COPY.en} key @returns {string} localized copy. */
    function c(key) {
      const table = COPY[language] || COPY.en
      const value = table[key]
      return typeof value === 'function' ? value : (value ?? COPY.en[key] ?? key)
    }

    /** @param {number} bytes @returns {string} compact byte size. */
    function sizeText(bytes) {
      if (!Number.isFinite(bytes) || bytes < 0) return ''
      if (bytes < 1024) return `${bytes} B`
      const units = ['KB', 'MB', 'GB', 'TB']
      let value = bytes / 1024
      let index = 0
      while (value >= 1024 && index < units.length - 1) {
        value /= 1024
        index += 1
      }
      return `${value >= 10 ? Math.round(value) : Math.round(value * 10) / 10} ${units[index]}`
    }

    /**
     * @param {string} name file name.
     * @returns {string} upper-case extension without the dot.
     */
    function extensionOf(name) {
      const match = /\.([A-Za-z0-9]{1,8})$/.exec(String(name || ''))
      return match === null ? '' : match[1].toUpperCase()
    }

    /**
     * Classify one draft attachment into the rail's one visual shape.
     * @param {{kind: string, file: File}} attachment draft attachment.
     * @returns {'image'|'video'|'audio'|'text'|'file'} block kind.
     */
    function kindOf(attachment) {
      if (attachment.kind === 'image') return 'image'
      const file = attachment.file
      const type = String(file?.type || '').toLowerCase()
      const ext = extensionOf(file?.name)
      if (type.startsWith('video/') || ['MP4', 'MOV', 'WEBM', 'M4V', 'AVI', 'MKV'].includes(ext)) return 'video'
      if (type.startsWith('audio/') || ['MP3', 'WAV', 'M4A', 'AAC', 'FLAC', 'OGG'].includes(ext)) return 'audio'
      if (type.startsWith('text/') || ['TXT', 'MD', 'MARKDOWN', 'JSON', 'YAML', 'YML', 'CSV', 'LOG', 'XML', 'HTML', 'CSS', 'JS', 'TS', 'TSX', 'JSX', 'PY', 'SH', 'SQL', 'RS', 'GO', 'JAVA', 'C', 'CPP', 'H'].includes(ext)) return 'text'
      return 'file'
    }

    /**
     * Members of a drop the entry API reports as directories; a directory File
     * is indistinguishable from an empty file otherwise.
     * @param {DataTransfer} transfer drop payload.
     * @param {readonly File[]} files dropped files in order.
     * @returns {Set<File>} the directory members, empty when unknown.
     */
    function droppedDirectories(transfer, files) {
      const directories = new Set()
      if (transfer.items === undefined) return directories
      let index = 0
      for (const item of transfer.items) {
        if (item.kind !== 'file') continue
        const file = files[index++]
        if (file === undefined) continue
        if (typeof item.webkitGetAsEntry !== 'function') continue
        const entry = item.webkitGetAsEntry()
        if (entry !== null && entry.isDirectory === true) directories.add(file)
      }
      return directories
    }

    /** Text kept beside the File so the block can report line and character counts. */
    const textStats = new WeakMap()

    /** Reading a bigger file for its meta line is not worth the memory. */
    const MAX_META_BYTES = 1 << 20

    /**
     * Read one small file's text once and cache its statistics; a file above
     * the cap answers null and the block falls back to name and size only.
     * @param {File} file browser file.
     * @returns {Promise<{text: string, chars: number, lines: number} | null>} its text, or null above the cap.
     */
    async function readTextStats(file) {
      const cached = textStats.get(file)
      if (cached !== undefined) return cached
      if (file.size > MAX_META_BYTES) {
        textStats.set(file, null)
        return null
      }
      const text = await file.text()
      const value = { text, chars: text.length, lines: text.split(/\r\n?|\n/u).length }
      textStats.set(file, value)
      return value
    }

    /**
     * Whether one pasted string is long enough to become a block.
     * @param {string} text clipboard text.
     * @returns {boolean} fold decision.
     */
    function shouldFold(text) {
      if (typeof text !== 'string') return false
      if (text.trim() === '') return false
      const limits = limitsOf()
      if (text.length >= limits.minChars) return true
      return text.split(/\r\n?|\n/u).length >= limits.minLines
    }

    /** @returns {{minChars: number, minLines: number}} thresholds, overridable from the console. */
    function limitsOf() {
      try {
        const stored = JSON.parse(window.localStorage.getItem('dsh-paste-hub.limits') || 'null')
        if (stored !== null && typeof stored === 'object') {
          return {
            minChars: Number.isFinite(stored.minChars) ? stored.minChars : DEFAULTS.minChars,
            minLines: Number.isFinite(stored.minLines) ? stored.minLines : DEFAULTS.minLines,
          }
        }
      } catch {
        /* a corrupt override falls back to the defaults */
      }
      return DEFAULTS
    }

    /**
     * Turn one pasted string into a text file so it can ride the attachment
     * pipeline: the model then reads a saved path instead of a draft wall.
     * @param {string} text pasted text.
     * @returns {File} text/plain file named after its first words.
     */
    function textFile(text) {
      const now = new Date()
      const clock = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`
      const head = text.replace(/\s+/gu, ' ').trim().slice(0, 18).replace(/[\\/:*?"<>|]/gu, '').trim()
      const base = head.length >= 2 ? head : 'pasted-text'
      return new File([text], `${base}-${clock}.txt`, { type: 'text/plain' })
    }

    /**
     * One compact chip: a 16px glyph, a truncated label, a hover ✕, and the
     * upload progress line. Every kind renders through this one shape.
     */
    function Block(props) {
      const { attachment, upload, onOpen, onRemove, onRetry, failure } = props
      const file = attachment?.file
      if (file === undefined || file === null) return null
      const kind = kindOf(attachment)
      // No uploads entry means the draft carries the file itself: an inline
      // subagent image, or a Desktop path reference that never uploads. Both
      // are settled states, not an upload in flight.
      const state = upload === undefined
        ? 'ready'
        : upload.status === 'uploading' ? 'uploading' : upload.status === 'ready' ? 'ready' : 'error'
      // A Host refusal carries a reason; retrying the same bytes cannot
      // succeed, so the chip's only way out is the ✕.
      const refused = state === 'error' && typeof upload?.reason === 'string'
      const [stats, setStats] = useState(kind === 'text' ? textStats.get(file) : undefined)
      const [videoUrl, setVideoUrl] = useState(null)
      const [hover, setHover] = useState(false)
      const chipRef = useRef(null)

      useEffect(() => {
        if (kind !== 'text' || stats !== undefined) return undefined
        let alive = true
        readTextStats(file).then(value => { if (alive) setStats(value ?? null) }, () => { if (alive) setStats(null) })
        return () => { alive = false }
      }, [file, kind, stats])

      // textStats only fills below the size cap; stats === null means "too
      // large to summarize", which is a settled answer, not a pending one.

      useEffect(() => {
        if (kind !== 'video') return undefined
        const url = URL.createObjectURL(file)
        setVideoUrl(url)
        return () => { URL.revokeObjectURL(url) }
      }, [file, kind])

      const label = useMemo(() => {
        // A text chip is named by its own first words, so several pastes stay
        // distinguishable; files keep their name. Both are clipped hard: the
        // chip is a pill, and the whole text lives in the hover preview.
        if (kind === 'text' && stats !== null && stats !== undefined) {
          return clip(firstLine(stats.text) || c('text'), 48)
        }
        return clip(file.name || c(kind === 'image' ? 'image' : kind === 'video' ? 'video' : kind === 'audio' ? 'audio' : kind === 'text' ? 'text' : 'file'), 48)
      }, [file, kind, stats])

      const meta = useMemo(() => {
        if (state === 'uploading') {
          const loaded = upload !== undefined && Number.isFinite(upload.loaded) ? sizeText(upload.loaded) : ''
          return loaded === '' ? c('uploading') : `${c('uploading')} ${loaded}`
        }
        if (state === 'error') return failure || c('failed')
        const parts = []
        if (kind === 'text' && stats !== null && stats !== undefined) {
          parts.push(c('chars')(stats.chars))
          parts.push(c('lines')(stats.lines))
        } else if (kind === 'video') {
          parts.push(extensionOf(file.name) || 'VIDEO')
        } else if (kind === 'audio') {
          parts.push(extensionOf(file.name) || 'AUDIO')
        } else if (kind !== 'image') {
          parts.push(extensionOf(file.name) || 'FILE')
        }
        if (file.size > 0) parts.push(sizeText(file.size))
        return parts.filter(Boolean).join(' · ')
      }, [state, upload, failure, kind, stats, file])

      const progress = state === 'uploading' && upload !== undefined && Number.isFinite(upload.total) && upload.total > 0
        ? Math.min(1, Math.max(0, upload.loaded / upload.total))
        : null

      const open = () => {
        if (refused) return
        if (state === 'error') {
          onRetry()
          return
        }
        onOpen()
      }

      return h('div', {
        [ATTR]: 'chip',
        'data-state': state,
        role: 'listitem',
        ref: chipRef,
        onMouseEnter: () => { setHover(true) },
        onMouseLeave: () => { setHover(false) },
        onFocus: () => { setHover(true) },
        onBlur: (event) => {
          if (event.currentTarget.contains(event.relatedTarget)) return
          setHover(false)
        },
      },
      // Everything except ✕ lives inside one button, so the whole face is the
      // preview target and the delete control stays a sibling.
      h('button', {
        type: 'button',
        [ATTR]: 'chipbtn',
        'aria-label': `${label} · ${meta}`,
        title: refused ? `${label} · ${meta}` : state === 'error' ? `${c('retry')}: ${label}` : `${c('preview')}: ${label}`,
        onClick: open,
      },
      h('span', { [ATTR]: 'icon' },
        kind === 'image'
          ? h('img', { src: attachment.previewUrl, alt: '', draggable: false })
          : kind === 'video' && videoUrl !== null
            ? h('video', {
              // The media fragment makes the browser seek to 0.1s, which is
              // what actually paints a first frame for a poster-less video.
              src: `${videoUrl}#t=0.1`,
              preload: 'auto',
              muted: true,
              playsInline: true,
              draggable: false,
              onLoadedMetadata: (event) => {
                try { event.currentTarget.currentTime = 0.1 } catch { /* seeking may be refused before the first frame */ }
              },
            })
            : kind === 'video'
              ? h(Glyph.film)
              : kind === 'text'
                ? h(Glyph.clipboard)
                : kind === 'audio'
                  ? h(Glyph.sound)
                  : h(Glyph.doc),
        kind === 'video' && state !== 'error' ? h('span', { [ATTR]: 'play' }, h(Glyph.play)) : null,
      ),
      h('span', { [ATTR]: 'label' }, label),
      ),
      state === 'uploading'
        ? h('span', { [ATTR]: 'track' }, h('span', {
          [ATTR]: 'bar',
          'data-indeterminate': progress === null ? '1' : '0',
          style: progress === null ? undefined : { width: `${String(Math.round(progress * 100))}%` },
        }))
        : null,
      h('button', {
        type: 'button',
        [ATTR]: 'x',
        'aria-label': `${c('remove')}: ${label}`,
        title: `${c('remove')}: ${label}`,
        onClick: onRemove,
      }, h(Glyph.close)),
      hover && state !== 'error'
        ? h(HoverPop, { anchor: chipRef, attachment, kind, label, meta, stats, videoUrl })
        : null,
      )
    }

    /**
     * Hover preview anchored under a chip: the head of a text, a thumbnail of
     * an image or video, or the file's facts. Presentation only — a click still
     * opens the full preview.
     */
    function HoverPop(props) {
      const { anchor, attachment, kind, label, meta, stats, videoUrl } = props
      const [pos, setPos] = useState(null)

      useEffect(() => {
        const el = anchor.current
        if (el === null) return undefined
        const place = () => {
          const rect = el.getBoundingClientRect()
          // Above the chip when the composer sits low, otherwise below it.
          const below = rect.top > 260
          setPos({
            left: Math.max(8, Math.min(rect.left, window.innerWidth - 452)),
            top: below ? rect.top - 8 : rect.bottom + 8,
            below,
          })
        }
        place()
        window.addEventListener('resize', place)
        window.addEventListener('scroll', place, true)
        return () => {
          window.removeEventListener('resize', place)
          window.removeEventListener('scroll', place, true)
        }
      }, [anchor])

      if (pos === null) return null
      const snippet = kind === 'text' && stats !== null && stats !== undefined
        ? stats.text.length > 700 ? `${stats.text.slice(0, 700)}…` : stats.text
        : null
      const pop = h('div', {
        [ATTR]: 'pop',
        role: 'tooltip',
        style: {
          left: `${String(Math.round(pos.left))}px`,
          top: `${String(Math.round(pos.top))}px`,
          transform: pos.below ? 'translateY(-100%)' : 'none',
        },
      },
      h('div', { [ATTR]: 'pophead' },
        h('span', { [ATTR]: 'poptitle' }, label),
        h('span', { [ATTR]: 'popmeta' }, meta),
      ),
      snippet !== null
        ? h('pre', { [ATTR]: 'popsnip' }, snippet)
        : kind === 'image'
          ? h('img', { [ATTR]: 'popimg', src: attachment.previewUrl, alt: '' })
          : null,
      )
      return createPortal === null ? pop : createPortal(pop, document.body)
    }

    /**
     * @param {string} value any label.
     * @param {number} max longest kept prefix.
     * @returns {string} the value clipped with an ellipsis.
     */
    function clip(value, max) {
      const text = String(value || '').replace(/\s+/gu, ' ').trim()
      return text.length <= max ? text : `${text.slice(0, max).trimEnd()}…`
    }

    /** @param {string} text multi-line text. @returns {string} its first non-empty line, trimmed. */
    function firstLine(text) {
      const lines = String(text || '').split(/\r\n?|\n/u)
      let index = 0
      while (index < lines.length && lines[index].trim() === '') index++
      // A fenced paste labels itself with its first code line, not the fence.
      if (index < lines.length && /^```/u.test(lines[index].trim())) {
        index++
        while (index < lines.length && lines[index].trim() === '') index++
      }
      return index < lines.length ? lines[index] : ''
    }

    /**
     * Copy plain text, preferring the async clipboard API and falling back to a
     * hidden textarea for older or permission-restricted pages.
     * @param {string} text text to copy.
     * @returns {Promise<boolean>} whether the copy succeeded.
     */
    async function copyText(text) {
      try {
        if (navigator.clipboard !== undefined && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(text)
          return true
        }
      } catch {
        /* fall through to the selection-based path */
      }
      try {
        const area = document.createElement('textarea')
        area.value = text
        area.setAttribute('readonly', '')
        area.style.position = 'fixed'
        area.style.top = '-1000px'
        area.style.opacity = '0'
        document.body.append(area)
        area.select()
        const ok = document.execCommand('copy')
        area.remove()
        return ok
      } catch {
        return false
      }
    }

    /**
     * Copy one blob (an image or other file) through the clipboard item API.
     * @param {Blob} blob source bytes.
     * @param {string} type MIME type to declare.
     * @returns {Promise<boolean>} whether the copy succeeded.
     */
    async function copyBlob(blob, type) {
      try {
        const Item = typeof globalThis.ClipboardItem === 'function' ? globalThis.ClipboardItem : undefined
        if (Item === undefined || navigator.clipboard?.write === undefined) return false
        await navigator.clipboard.write([new Item({ [type]: blob })])
        return true
      } catch {
        return false
      }
    }

    /**
     * A copy control that confirms itself, then returns to rest.
     * @param {object} props `{ label, copiedLabel, run }` where run yields a boolean.
     * @returns {React.ReactNode} the button.
     */
    function CopyButton(props) {
      const { label, copiedLabel, run } = props
      const [state, setState] = useState('idle')
      const timer = useRef(0)
      useEffect(() => () => { window.clearTimeout(timer.current) }, [])
      const onClick = async (event) => {
        event.stopPropagation()
        if (state === 'busy') return
        setState('busy')
        const ok = await run()
        setState(ok ? 'done' : 'failed')
        window.clearTimeout(timer.current)
        timer.current = window.setTimeout(() => { setState('idle') }, 1600)
      }
      const text = state === 'done' ? copiedLabel : state === 'failed' ? c('copyFailed') : label
      return h('button', {
        type: 'button',
        [ATTR]: 'copy',
        'data-state': state,
        'aria-label': text,
        title: text,
        onClick,
      }, h(state === 'done' ? Glyph.check : Glyph.copy), h('span', null, text))
    }

    /** Full-viewport preview of one block: media, text, or file facts. */
    function Preview(props) {
      const { attachment, onClose } = props
      const file = attachment?.file
      if (file === undefined || file === null) return null
      const kind = kindOf(attachment)
      const closeRef = useRef(null)
      const [text, setText] = useState(null)
      const [error, setError] = useState(null)
      const [videoUrl, setVideoUrl] = useState(null)

      useEffect(() => {
        closeRef.current?.focus()
        const onKey = (event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            onClose()
            return
          }
          if (event.key !== 'Tab') return
          // Keep Tab on the dialog's own controls while it is modal.
          const root = closeRef.current === null ? null : closeRef.current.closest('[data-paste-hub="panel"]')
          if (root === undefined || root === null) return
          const focusable = [...root.querySelectorAll('button, [href], audio[controls], video[controls], [tabindex]:not([tabindex="-1"])')]
          if (focusable.length === 0) return
          const first = focusable[0]
          const last = focusable[focusable.length - 1]
          const active = document.activeElement
          if (event.shiftKey && active === first) { event.preventDefault(); last.focus() }
          else if (!event.shiftKey && active === last) { event.preventDefault(); first.focus() }
        }
        document.addEventListener('keydown', onKey, true)
        return () => document.removeEventListener('keydown', onKey, true)
      }, [onClose])

      useEffect(() => {
        if (kind !== 'text') return undefined
        let alive = true
        // Same cap as the meta line; a larger file previews its head with a
        // truncation note instead of loading fully into memory.
        const head = file.size > MAX_META_BYTES ? file.slice(0, MAX_META_BYTES) : file
        head.text().then(value => {
          if (!alive) return
          setText(file.size > MAX_META_BYTES ? `${value}\n\n— ${c('truncated')(file.size)} —` : value)
        }, () => { if (alive) setError(c('loadFailed')) })
        return () => { alive = false }
      }, [file, kind])

      useEffect(() => {
        if (kind !== 'video' && kind !== 'audio') return undefined
        const url = URL.createObjectURL(file)
        setVideoUrl(url)
        return () => { URL.revokeObjectURL(url) }
      }, [file, kind])

      const panel = h('div', {
        [ATTR]: 'panel',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': file.name,
        onClick: (event) => event.stopPropagation(),
      },
      h('div', { [ATTR]: 'panelhead' },
        h('span', { [ATTR]: 'paneltitle' }, file.name || c(kind)),
        h('span', { [ATTR]: 'panelmeta' }, [extensionOf(file.name), sizeText(file.size)].filter(Boolean).join(' · ')),
        // Text copies its full body; an image copies its bytes; anything else
        // copies its name, which is the only useful text it has.
        CopyButton({
          label: kind === 'text' ? c('copyText') : kind === 'image' ? c('copyImage') : c('copy'),
          copiedLabel: c('copied'),
          run: async () => {
            if (kind === 'text') {
              try { return await copyText(text === null ? await file.text() : text) } catch { return false }
            }
            if (kind === 'image') return copyBlob(file, file.type || 'image/png')
            return copyText(file.name)
          },
        }),
        h('button', {
          type: 'button',
          ref: closeRef,
          [ATTR]: 'close',
          'aria-label': c('closePreview'),
          title: c('closePreview'),
          onClick: onClose,
        }, h(Glyph.close)),
      ),
      kind === 'image'
        ? h('img', { [ATTR]: 'media', src: attachment.previewUrl, alt: file.name })
        : kind === 'video' && videoUrl !== null
          ? h('video', { [ATTR]: 'media', src: videoUrl, controls: true, autoPlay: true, playsInline: true })
          : kind === 'audio' && videoUrl !== null
            ? h('audio', { src: videoUrl, controls: true, autoPlay: true, style: { width: 'min(560px,80vw)', marginTop: '8px' } })
            : kind === 'text'
              ? error !== null
                ? h('div', { [ATTR]: 'empty' }, error)
                : text === null
                  ? h('div', { [ATTR]: 'empty' }, c('loading'))
                  : h('pre', { [ATTR]: 'text' }, text)
              : h('div', { [ATTR]: 'empty' }, [file.name, extensionOf(file.name), sizeText(file.size)].filter(Boolean).join(' · ')),
      )
      return h('div', { [ATTR]: 'scrim', onClick: onClose }, panel)
    }

    /** Full-viewport drop invitation while a file drag hovers this composer. */
    function DropOverlay(props) {
      const { limits } = props
      return h('div', { [ATTR]: 'overlay' },
        h('div', { [ATTR]: 'dropcard' },
          h('div', { [ATTR]: 'droptitle' }, c('dropTitle')),
          limits === undefined
            ? null
            : h('div', { [ATTR]: 'droplimit' }, c('dropLimit')(limits.count, limits.size)),
        ),
      )
    }

    /* ------------------------------------------------------------------ *
     * Inline text references
     *
     * A pasted text becomes one chip INSIDE the draft line ("粘贴「第一行…」"),
     * not an attachment card. The chip carries a short id; the body lives in
     * this plugin's own store, so a draft of any length stays tiny. At submit
     * time the registered reference codec expands the chip back to the full
     * text, in place — which is what makes a message read as prose.
     * ------------------------------------------------------------------ */

    /** Chip source name for pasted text; must match the registered trigger source. */
    const TEXT_SOURCE = 'paste-hub-text'
    /** Chip source name for a media attachment's inline marker. */
    const MEDIA_SOURCE = 'paste-hub-media'
    /** Both chip sources, for DOM queries and occurrence filtering. */
    const CHIP_SOURCES = [TEXT_SOURCE, MEDIA_SOURCE]
    /** Body store prefix; one localStorage entry per chip. */
    const BODY_PREFIX = 'dsh-paste-hub.body.'
    /** Index of live body ids, most recent last. */
    const BODY_INDEX = 'dsh-paste-hub.bodies'
    /** Kept bodies before the oldest is evicted. */
    const MAX_BODIES = 40
    /** A single body this large is refused rather than stored. */
    const MAX_BODY_CHARS = 400000

    /** @param {Storage | undefined} store @returns {readonly string[]} live body ids, newest last. */
    function bodyIndex(store) {
      try {
        const raw = JSON.parse(store?.getItem(BODY_INDEX) ?? '[]')
        return Array.isArray(raw) ? raw.filter(value => typeof value === 'string') : []
      } catch {
        return []
      }
    }

    /** @param {Storage | undefined} store @param {readonly string[]} ids */
    function writeBodyIndex(store, ids) {
      try { store?.setItem(BODY_INDEX, JSON.stringify(ids)) } catch { /* storage full or denied */ }
    }

    /**
     * Store one pasted body and return its short id.
     * @param {string} text pasted text.
     * @returns {string | null} the id, or null when the text is too large or storage refused.
     */
    function storeBody(text) {
      if (text.length > MAX_BODY_CHARS) return null
      let store
      try { store = window.localStorage } catch { return null }
      const id = `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
      try { store.setItem(`${BODY_PREFIX}${id}`, text) } catch { return null }
      const ids = [...bodyIndex(store), id]
      while (ids.length > MAX_BODIES) {
        const dropped = ids.shift()
        try { store.removeItem(`${BODY_PREFIX}${dropped}`) } catch { /* already gone */ }
      }
      writeBodyIndex(store, ids)
      return id
    }

    /**
     * @param {string} id body id.
     * @returns {string | null} the stored text, or null when evicted.
     */
    function readBody(id) {
      try {
        return window.localStorage.getItem(`${BODY_PREFIX}${id}`)
      } catch {
        return null
      }
    }

    /**
     * Insert one pasted text as an inline reference chip.
     * @param {object} live current rail props.
     * @param {string} text pasted text.
     * @param {Element} target the editor surface that received the paste.
     * @returns {boolean} whether the chip was inserted.
     */
    function insertTextReference(live, text, target) {
      const actx = live.pasteHubActx
      const actions = live.inputActions
      if (actx === undefined || actions === undefined || typeof actx.bail !== 'function') return false
      const span = actions.captureInsertion()
      if (span === undefined) return false
      const id = storeBody(text)
      if (id === null) return false
      const label = clip(firstLine(text), 24) || c('text')
      try {
        const accepted = actx.bail(actx, 'slash/input-insert-reference', {
          // A chip WITHOUT `appearance` renders a literal "@" marker before the
          // label; naming a glyph suppresses it.
          reference: { source: TEXT_SOURCE, ref: id, label, appearance: 'file', clipboardText: label },
          span,
        }) === true
        if (!accepted) {
          try { window.localStorage.removeItem(`${BODY_PREFIX}${id}`) } catch { /* nothing to undo */ }
          return false
        }
        // The rendered chip shows only its label, so remember the mapping the
        // hover path needs to find this body again.
        labelToBody.set(label, id)
        return true
      } catch {
        try { window.localStorage.removeItem(`${BODY_PREFIX}${id}`) } catch { /* nothing to undo */ }
        return false
      }
    }

    /**
     * The composer's attachment rail: one block shape for every kind.
     * @param {object} props ComposerAttachmentsOwnerProps plus the locale seat.
     * @returns {React.ReactNode} the rail, its overlays, and its stylesheet.
     */
    function PasteHubRail(props) {
      const {
        attachments, canAcceptDrop, onAddFiles, onRemoveAttachment, uploads, onRetryFile,
        uploadFailureText, dropLimits, inputActions,
      } = props
      const hostRef = useRef(null)
      const [previewId, setPreviewId] = useState(null)
      const [dragging, setDragging] = useState(false)
      // The chip↔attachment map is module state, so changing it must request a
      // render: the rail hides attachments that already own a chip.
      const [markedVersion, setMarkedVersion] = useState(0)
      const dragDepth = useRef(0)
      const liveRef = useRef(props)
      liveRef.current = props

      // Let a media chip's click reach this rail's preview dialog.
      useEffect(() => {
        openAttachmentById = (attachmentId) => {
          const target = allAttachments.find(item => String(item.id) === String(attachmentId))
          if (target === undefined) return false
          setPreviewId(String(target.id))
          return true
        }
        return () => { if (typeof openAttachmentById === 'function') openAttachmentById = null }
      }, [attachments])

      // Publish this draft's chip refs so the hover path can map a chip element
      // to its own body (labels are not identities).
      const inputState = typeof props.useInput === 'function' ? props.useInput(state => state) : undefined
      const occurrences = inputState !== undefined && inputState !== null && Array.isArray(inputState.occurrences)
        ? inputState.occurrences
        : []
      const chipRefs = occurrences.filter(item => item !== null && item.source === TEXT_SOURCE).map(item => String(item.ref))
      const mediaRefs = occurrences.filter(item => item !== null && item.source === MEDIA_SOURCE).map(item => String(item.ref))
      if (mediaRefs.length !== liveMediaRefs.length || mediaRefs.some((ref, index) => ref !== liveMediaRefs[index])) {
        liveMediaRefs = mediaRefs
      }
      // Position numbering for sent markers: draft order, renumbered on every
      // change, so "图1" in the prose always means the first image in the text.
      mediaOrdinal.clear()
      mediaRefs.forEach((ref, index) => { mediaOrdinal.set(ref, index + 1) })
      // Chips and attachments are two halves of one paste: when an undo (or a
      // Backspace on the chip) removes the marker, the attachment it marks must
      // go too, or the rail keeps an orphan the prose no longer mentions. This
      // runs after `occurrences` is read, so the dependency is initialized.
      useEffect(() => {
        // Only reconcile once a marker has been issued; before that, every
        // attachment is simply unmarked and must stay.
        if (mediaToAttachment.size === 0) return
        const present = new Set(
          occurrences.filter(item => item?.source === MEDIA_SOURCE).map(item => String(item.ref)),
        )
        let dropped = false
        for (const [ref, attachmentId] of [...mediaToAttachment]) {
          if (present.has(ref)) {
            // Remember that this marker reached the draft: only a marker we
            // have actually seen can be "gone" later.
            mediaSeen.add(ref)
            continue
          }
          // The editor publishes its occurrence list a render after the insert.
          // A ref that was never observed is a race, not a removal; deleting it
          // here would drop the attachment of a chip that is about to appear.
          if (!mediaSeen.has(ref)) continue
          mediaToAttachment.delete(ref)
          mediaSeen.delete(ref)
          onRemoveAttachment?.(attachmentId)
          dropped = true
        }
        if (dropped) setMarkedVersion(value => value + 1)
      }, [occurrencesKey(occurrences)])
      // Cheap identity check: republish only when the order actually changed.
      if (chipRefs.length !== liveChipRefs.length || chipRefs.some((ref, index) => ref !== liveChipRefs[index])) {
        liveChipRefs = chipRefs
      }

      // A draft attachment without its browser File cannot be shown or removed
      // meaningfully; skipping it keeps a malformed record from blanking the rail.
      const allAttachments = (Array.isArray(attachments) ? attachments : [])
        .filter(item => item !== null && typeof item === 'object' && item.file !== undefined && item.file !== null)

      // An attachment that already owns an inline chip is shown BY THAT CHIP in
      // the draft line, so the rail must not draw it a second time — two pills
      // for one paste is the duplicate this hides. (Sending is unaffected: the
      // attachment still travels with the message.)
      const markedIds = new Set([...mediaToAttachment.values()].map(String))
      void markedVersion
      const list = allAttachments.filter(item => !markedIds.has(String(item.id)))
      // Media chip previews resolve their attachment from here.
      liveAttachments = allAttachments
      const uploadsMap = uploads !== null && typeof uploads === 'object' ? uploads : {}

      // Pair each media chip with the durable reference its upload produced, so
      // the sent message can resolve the image again after the draft is gone.
      for (const [ref, attachmentId] of mediaToAttachment) {
        const upload = uploadsMap[String(attachmentId)]
        if (upload !== undefined && upload.status === 'ready' && upload.file !== undefined) {
          rememberDurable(ref, upload.file)
        }
      }


      // Flush queued markers: the attachment ids exist only after the composer
      // published the draft, so the paste path hands the batch forward.
      useEffect(() => {
        if (pendingMarkers.length === 0) return
        const liveNow = liveRef.current
        for (const batch of pendingMarkers.splice(0, pendingMarkers.length)) {
          // `allAttachments`, not `list`: a just-marked item is already hidden
          // from the rail, and the second batch in one gesture must still see
          // everything added since its snapshot.
          const added = allAttachments
            .filter(item => !batch.before.has(String(item.id)) && !mediaToAttachment.has(String(item.id)))
            .filter(item => ![...mediaToAttachment.values()].includes(String(item.id)))
            .map(item => ({ id: String(item.id), file: item.file }))
          // Continue numbering from whatever this draft already shows, so a
          // second paste appends 图2 rather than repeating 图1.
          let cursor = Math.max(highestOrdinal(), 0)
          added.forEach((item, index) => {
            const label = clip(item.file?.name || batch.labels[index] || c('file'), 24)
            cursor += 1
            // The label is recorded inside on the returned ref.
            insertMediaReference(liveNow, item.id, label, cursor)
          })
        }
        // The map now hides these from the rail; re-render so the duplicate
        // pill disappears instead of waiting for an unrelated update.
        setMarkedVersion(value => value + 1)
      }, [attachments])


      const describeFailure = useCallback((reason) => {
        try {
          const text = uploadFailureText?.(reason)
          return typeof text === 'string' && text !== '' ? text : c('failed')
        } catch {
          return c('failed')
        }
      }, [uploadFailureText])

      // The composer card this rail lives in; every gesture below is scoped to it.
      const cardOf = useCallback(() => {
        const host = hostRef.current
        if (host === null || typeof host.closest !== 'function') return null
        return host.closest('[data-composer-card]')
      }, [])

      /**
       * Own every paste into this composer's draft surface.
       *
       * Two cases, one rule: what lands is the thing the user meant, never a
       * file plus its URL text.
       *
       *   - Clipboard carries files (a copied image, a screenshot, a dragged
       *     file): add them and DROP the accompanying text. A webpage image
       *     copy carries `text/plain` and `text/html` beside the bitmap, and
       *     the shipped handler adds both — the thumbnail plus a raw URL line.
       *   - Clipboard carries text only: fold it into one chip.
       *
       * A composer that refuses files, or a draft surface that is not live,
       * keeps the native behavior.
       */
      useEffect(() => {
        const describe = (data) => {
          const items = data.items === undefined ? [] : [...data.items]
          const files = items.filter(item => item.kind === 'file')
            .map(item => (typeof item.getAsFile === 'function' ? item.getAsFile() : null))
            .filter(file => file !== null)
          const directories = new Set()
          let index = 0
          for (const item of items) {
            if (item.kind !== 'file') continue
            const file = files[index++]
            if (file === undefined) continue
            if (typeof item.webkitGetAsEntry !== 'function') continue
            const entry = item.webkitGetAsEntry()
            if (entry !== null && entry.isDirectory === true) directories.add(file)
          }
          return { files, directories }
        }

        const onPaste = (event) => {
          if (event.defaultPrevented) return
          const data = event.clipboardData
          if (data === null || data === undefined) return
          const target = event.target
          if (!(target instanceof Element)) return
          // A native control inside the card (search box, picker) owns its
          // paste; only the draft surface itself folds.
          if (target.closest('input, textarea, select') !== null) return
          const card = cardOf()
          if (card === null || !card.contains(target)) return
          const live = liveRef.current
          if (live.canAcceptDrop === false || typeof live.onAddFiles !== 'function') return

          const { files, directories } = describe(data)

          // Files win outright: add them, and never let the accompanying
          // URL/HTML text reach the editor. Each added attachment ALSO gets an
          // inline marker at the caret, so the block reads as part of the prose
          // and Ctrl+Z removes it like any other edit.
          if (files.length > 0) {
            event.preventDefault()
            event.stopPropagation()
            const before = new Set((Array.isArray(live.attachments) ? live.attachments : []).map(item => String(item.id)))
            live.onAddFiles(files, directories.size === 0 ? undefined : directories)
            // The attachment ids appear on the next render; mark them then.
            pendingMarkers.push({ before, labels: files.map(file => file.name || c('file')) })
            return
          }

          const text = data.getData('text/plain')
          if (text === '' || !shouldFold(text)) return
          event.preventDefault()
          event.stopPropagation()

          // Pasted text is an INLINE reference, not an attachment: it lands in
          // the draft where the caret is, so several pastes stay distinguishable
          // by position, and the sent message reads as prose. The reference
          // codec expands it back to the full text at submit time.
          const inserted = insertTextReference(live, text, target)
          if (inserted) return
          // No reference seam (an older shell, or a composer that refused the
          // chip): fall back to an attachment so the content is never lost.
          try {
            live.onAddFiles([textFile(text)])
          } catch {
            const actions = live.inputActions
            try { actions?.insertText?.(text, actions.captureInsertion()) } catch { /* already consumed */ }
          }
        }
        const onDragEnd = () => { dragDepth.current = 0; setDragging(false) }
        document.addEventListener('paste', onPaste, true)
        document.addEventListener('dragend', onDragEnd, true)
        return () => {
          document.removeEventListener('paste', onPaste, true)
          document.removeEventListener('dragend', onDragEnd, true)
        }
      }, [cardOf])

      // The right sidebar's document preview has no quote trigger of its own;
      // selections there float one, routed to this composer's quote insertion.
      useEffect(() => installSidebarQuote(liveRef), [])

      // File drop owned by this rail, mirroring the shipped routing rules.
      useEffect(() => {
        const fileDrag = (event) => {
          const data = event.dataTransfer
          if (data === null) return false
          const types = data.types === undefined ? [] : [...data.types]
          // FILE_DRAG_TOKEN_TYPE, an application-local image drag.
          return types.includes('Files') || types.includes('application/x-dsh-file')
        }
        const acceptsFiles = (event) => {
          if (!fileDrag(event)) return false
          const card = cardOf()
          if (card === null) return false
          const target = event.target
          // One drop addresses exactly the composer under the pointer, so two
          // mounted rails never both ingest the same files.
          return target instanceof Element && card.contains(target)
        }
        const onEnter = (event) => {
          if (!acceptsFiles(event)) return
          event.preventDefault()
          dragDepth.current += 1
          setDragging(true)
        }
        const onOver = (event) => {
          if (!acceptsFiles(event)) return
          event.preventDefault()
          const live = liveRef.current
          event.dataTransfer.dropEffect = live.canAcceptDrop === false ? 'none' : 'copy'
        }
        const onLeave = (event) => {
          // Depth drains on every file-drag leave, even one that left this
          // card, or the invitation never clears.
          if (!fileDrag(event)) return
          dragDepth.current = Math.max(0, dragDepth.current - 1)
          if (dragDepth.current === 0) setDragging(false)
        }
        const onDrop = (event) => {
          if (!acceptsFiles(event)) return
          event.preventDefault()
          dragDepth.current = 0
          setDragging(false)
          const live = liveRef.current
          if (live.canAcceptDrop === false) return
          const types = event.dataTransfer.types === undefined ? [] : [...event.dataTransfer.types]
          const local = types.includes('application/x-dsh-file') ? live.readFileDrag?.(event.dataTransfer) : undefined
          const files = local === undefined
            ? (event.dataTransfer.files === undefined ? [] : [...event.dataTransfer.files])
            : [local]
          if (files.length === 0) return
          const directories = local === undefined ? droppedDirectories(event.dataTransfer, files) : undefined
          live.onAddFiles?.(files, directories)
        }
        document.addEventListener('dragenter', onEnter, true)
        document.addEventListener('dragover', onOver, true)
        document.addEventListener('dragleave', onLeave, true)
        document.addEventListener('drop', onDrop, true)
        return () => {
          document.removeEventListener('dragenter', onEnter, true)
          document.removeEventListener('dragover', onOver, true)
          document.removeEventListener('dragleave', onLeave, true)
          document.removeEventListener('drop', onDrop, true)
        }
      }, [cardOf])

      // The preview tracks the attachment id, not a stale object, so a
      // reissued draft entry (upload completion replacing the preview URL)
      // keeps showing the live one; a removed id closes the dialog.
      // Lookup is over allAttachments, NOT the rail's `list`: a chip-marked
      // attachment is hidden from the rail row (its chip is the visual), and
      // looking it up in `list` would close the dialog the chip's click just
      // opened.
      const preview = previewId === null
        ? null
        : (allAttachments.find(item => String(item.id) === String(previewId)) ?? null)
      useEffect(() => {
        if (previewId !== null && preview === null) setPreviewId(null)
      }, [previewId, preview])

      const overlay = (node) => (createPortal === null ? node : createPortal(node, document.body))

      return h(React.Fragment, null,
        h('div', { [ATTR]: 'host', ref: hostRef, style: { display: 'contents' } },
          list.length === 0
            ? null
            : h('div', { [ATTR]: 'rail', role: 'list', 'aria-label': c('rail') },
              list.map((attachment) => {
                const upload = uploadsMap[attachment.id]
                const failure = upload !== undefined && upload.status === 'error' && typeof upload.reason === 'string'
                  ? describeFailure(upload.reason)
                  : undefined
                return h(Block, {
                  key: String(attachment.id),
                  attachment,
                  upload,
                  failure,
                  onOpen: () => { setPreviewId(String(attachment.id)) },
                  onRemove: () => { onRemoveAttachment?.(attachment.id) },
                  onRetry: () => { onRetryFile?.(attachment.id) },
                })
              }),
            ),
        ),
        preview === null ? null : overlay(h(Preview, { attachment: preview, onClose: () => { setPreviewId(null) } })),
        dragging ? overlay(h(DropOverlay, { limits: dropLimits })) : null,
      )
    }

    /** Rail host plus the inline text-reference source. */
    const inject = ['slots']

    /**
     * @param {object} ctx client root context.
     */
    function apply(ctx) {
      ctx.effect(() => {
        const el = document.createElement('style')
        el.setAttribute('data-paste-hub-style', '1')
        el.textContent = CSS
        document.head.append(el)
        return () => { el.remove() }
      }, 'dsh-paste-pills: stylesheet')

      ctx.effect(() => installChipHover(), 'dsh-paste-pills: chip hover preview')


      // Sent messages: a media marker renders as the same pill the draft uses,
      // instead of leaking as raw "[图1：…]" text.
      ctx.inject(['uiConversation', 'slots'], (scope) => {
        scope.effect(
          () => scope.uiConversation.userText.register(mediaMarkerRule),
          'dsh-paste-pills: sent media marker rule',
        )
        scope.effect(
          () => scope.uiConversation.userText.register(pasteEnvelopeRule),
          'dsh-paste-pills: sent text envelope rule',
        )
        scope.effect(
          () => scope.uiConversation.userText.register(pasteLinkRule),
          'dsh-paste-pills: sent link marker rule',
        )
        scope.effect(
          () => scope.uiConversation.userText.register(quoteBlockRule),
          'dsh-paste-pills: sent quote block rule',
        )
        // ONE inject for the keyed node slot, yielding every registration: a
        // second inject call for the same slot key never registers, which is
        // exactly why the text envelopes once leaked as raw text while the
        // media marker (registered first) still rendered.
        // The transcript's own quote trigger, replaced by this plugin's
        // toolbar: same key as the shipped action, lower priority wins.
        scope.slots.inject('conversation.chat.text-interaction', () => scope.slots.register({
          name: 'conversation.chat.text-interaction',
          key: 'quote',
          priority: -1,
        }, TranscriptQuoteBar))
        scope.slots.inject('conversation.user.text.node', function* () {
          yield scope.slots.register({
            name: 'conversation.user.text.node',
            key: 'pasteHubMarker',
            priority: 100,
          }, SentMediaPill)
          yield scope.slots.register({
            name: 'conversation.user.text.node',
            key: 'pasteHubText',
            priority: 100,
          }, SentTextPill)
          yield scope.slots.register({
            name: 'conversation.user.text.node',
            key: 'pasteHubLink',
            priority: 100,
          }, SentTextPill)
          yield scope.slots.register({
            name: 'conversation.user.text.node',
            key: 'pasteHubQuote',
            priority: 100,
          }, SentTextPill)
        })
      })

      // One trigger source owns the chip's send-time expansion AND its click
      // preview. `ctx.inject` defers until the trigger service is live: a
      // one-shot `ctx.get` at apply time can miss it and then the chip never
      // gets a serializer or a click target.
      ctx.inject(['inputTriggers'], (scope) => scope.effect(() => scope.inputTriggers.registerSource({
          trigger: '/',
          name: TEXT_SOURCE,
          order: 900,
          showGroupTitle: false,
          candidates: () => Promise.resolve([]),
          onPick: () => ({ insert: undefined }),
          codec: {
            // Copying a chip out of the draft yields its label, not the body.
            clipboardText: ref => clip(firstLine(readBody(ref) ?? ''), 24) || c('text'),
            // The send path wraps each chip in a labeled envelope: the model
            // still reads the full body, while the transcript's rule collapses
            // it back into the pill the composer showed.
            serialize: (ref) => {
              const envelope = textEnvelope(ref)
              if (envelope === null) return Promise.reject(new Error(c('lostBody')))
              return Promise.resolve(envelope)
            },
          },
          // A click on the chip opens the full body in this plugin's dialog.
          openReference: (_session, reference) => {
            const body = readBody(reference.ref)
            if (body === null) return false
            showTextPreview(body)
            return true
          },
        }), 'dsh-paste-pills: inline text references'))

      // Media chips carry no body: the attachment is the payload. The source
      // exists so a click opens the attachment's preview and the chip keeps a
      // stable clipboard form.
      ctx.inject(['inputTriggers'], (scope) => scope.effect(() => scope.inputTriggers.registerSource({
        trigger: '/',
        name: MEDIA_SOURCE,
        order: 901,
        showGroupTitle: false,
        candidates: () => Promise.resolve([]),
        onPick: () => ({ insert: undefined }),
        codec: {
          clipboardText: ref => mediaLabel(ref),
          // The chip expands to a readable positional marker ("[图1：…]").
          // The attachment still carries the pixels; the marker gives the model
          // (and the transcript) an explicit anchor for "which image".
          serialize: ref => Promise.resolve(mediaMarker(ref)),
        },
        openReference: (_session, reference) => {
          const attachmentId = attachmentOfMedia(reference.ref)
          if (attachmentId === undefined) return false
          // Report the real outcome: claiming success while no mounted rail
          // opened the dialog would swallow the click silently.
          return openAttachmentPreview(attachmentId)
        },
      }), 'dsh-paste-pills: inline media references'))

      ctx.slots.inject('conversation.input.attachments', () => ctx.slots.register({
        name: 'conversation.input.attachments',
        // Lower priority wins a single slot; the shipped rail registers at 0.
        priority: -1,
        inject: (sessionId) => ({
          // The session scope carries the scoped-event channel the chip insert
          // rides; absent for a blank composer, which falls back to a file.
          pasteHubActx: (() => {
            try {
              return ctx.get('sessions')?.scope?.(sessionId)
            } catch {
              return undefined
            }
          })(),
          // Original bytes of an application-local image drag; absent where the
          // file-drag plugin is not mounted, which only loses that gesture.
          readFileDrag: (transfer) => {
            try {
              return ctx.get('fileDrag')?.read?.(transfer)
            } catch {
              return undefined
            }
          },
        }),
      }, PasteHubRail))
    }

    /* ------------------------------------------------------------------ *
     * Chip hover preview
     *
     * The inline chip is rendered by the composer's own editor, not by this
     * plugin, so a React floating element cannot be attached to it. These
     * listeners watch the chip attribute instead, and show one shared popover
     * positioned under whichever chip the pointer is on.
     * ------------------------------------------------------------------ */

    /** Hover delay before a chip preview appears. */
    const HOVER_DELAY_MS = 180
    /** Grace period after leaving before the preview hides. */
    const HOVER_LEAVE_MS = 60
    /** Longest body excerpt shown in the hover card. */
    const HOVER_CHARS = 700

    /**
     * Install the shared chip-hover popover for this document.
     * @returns {() => void} teardown.
     */
    function installChipHover() {
      let pop = null
      let showTimer = 0
      let hideTimer = 0
      let hoverUrl = null

      const hide = () => {
        window.clearTimeout(showTimer)
        window.clearTimeout(hideTimer)
        showTimer = 0
        hideTimer = 0
        if (hoverUrl !== null) {
          try { URL.revokeObjectURL(hoverUrl) } catch { /* already gone */ }
          hoverUrl = null
        }
        if (pop !== null) {
          pop.remove()
          pop = null
        }
      }

      // Either chip kind: a pasted text (body preview) or a media marker
      // (thumbnail / file facts). Matching only text was why an image chip
      // never showed a preview.
      const chipOf = (node) => {
        if (!(node instanceof Element)) return null
        for (const source of CHIP_SOURCES) {
          const chip = node.closest(`[data-composer-chip="${source}"]`)
          if (chip !== null) return chip
        }
        // Transcript pills hover the same way composer chips do.
        for (const kind of ['sentpill', 'sentmarker']) {
          const pill = node.closest(`[${ATTR}="${kind}"]`)
          if (pill !== null) return pill
        }
        return null
      }

      const show = (chip) => {
        hide()
        const source = chip.getAttribute('data-composer-chip')
        const sent = chip.getAttribute(ATTR)
        const el = document.createElement('div')
        el.setAttribute('data-paste-hub', 'pop')
        el.setAttribute('role', 'tooltip')

        const head = document.createElement('div')
        head.setAttribute('data-paste-hub', 'pophead')
        const title = document.createElement('span')
        title.setAttribute('data-paste-hub', 'poptitle')
        const meta = document.createElement('span')
        meta.setAttribute('data-paste-hub', 'popmeta')
        head.append(title, meta)
        // A head with no title (the text case) still earns its space by
        // carrying the size facts on the right.
        el.append(head)

        if (sent === 'sentmarker') {
          // A sent image pill previews the bytes snapshotted at send time.
          const key = chip.getAttribute(`${ATTR}-hoverkey`) ?? ''
          const file = sentFiles.get(key)
          if (file === undefined) return
          title.textContent = clip(file.name || c('file'), 40)
          meta.textContent = [extensionOf(file.name), sizeText(file.size ?? 0)].filter(Boolean).join(' · ')
          if (String(file.type).startsWith('image/')) {
            hoverUrl = URL.createObjectURL(file)
            const img = document.createElement('img')
            img.setAttribute('data-paste-hub', 'popimg')
            img.src = hoverUrl
            img.alt = file.name ?? ''
            el.append(img)
          } else {
            const line = document.createElement('div')
            line.setAttribute('data-paste-hub', 'empty')
            line.textContent = `${c('preview')}: ${clip(file.name || c('file'), 60)}`
            el.append(line)
          }
        } else if (sent === 'sentpill') {
          // A sent text/code/link/quote pill previews the body it carried.
          const key = chip.getAttribute(`${ATTR}-hoverkey`) ?? ''
          const entry = sentBodies.get(key)
          if (entry === undefined) return
          // The snippet below already opens with the first line; a title here
          // would repeat it.
          meta.textContent = `${c('chars')(entry.body.length)} · ${c('lines')(entry.body.split(/\r\n?|\n/u).length)}`
          const pre = document.createElement('pre')
          pre.setAttribute('data-paste-hub', 'popsnip')
          pre.textContent = entry.body.length > HOVER_CHARS ? `${entry.body.slice(0, HOVER_CHARS)}…` : entry.body
          el.append(pre)
        } else if (source === MEDIA_SOURCE) {
          // A media chip previews the attachment it stands for.
          const ref = mediaRefOfChip(chip)
          const attachment = ref === undefined ? undefined : attachmentOfMedia(ref)
          const draft = attachment === undefined
            ? undefined
            : (Array.isArray(liveAttachments) ? liveAttachments : [])
              .find(item => item !== null && String(item.id) === String(attachment))
          if (draft === undefined) return
          const file = draft.file
          title.textContent = clip(file?.name || c('file'), 40)
          meta.textContent = [extensionOf(file?.name), sizeText(file?.size ?? 0)].filter(Boolean).join(' · ')
          const kind = kindOf(draft)
          if (kind === 'image' && typeof draft.previewUrl === 'string') {
            const img = document.createElement('img')
            img.setAttribute('data-paste-hub', 'popimg')
            img.src = draft.previewUrl
            img.alt = file?.name ?? ''
            el.append(img)
          } else {
            // No inline still for a video or a document; the chip's own open
            // gesture (click) handles those.
            const line = document.createElement('div')
            line.setAttribute('data-paste-hub', 'empty')
            line.textContent = `${c('preview')}: ${clip(file?.name || c('file'), 60)}`
            el.append(line)
          }
        } else {
          const body = readBodyOfChip(chip)
          if (body === null) return
          // The body below already starts with this text, so the head carries
          // only the size facts — no duplicated title line.
          meta.textContent = `${c('chars')(body.length)} · ${c('lines')(body.split(/\r\n?|\n/u).length)}`
          const pre = document.createElement('pre')
          pre.setAttribute('data-paste-hub', 'popsnip')
          pre.textContent = body.length > HOVER_CHARS ? `${body.slice(0, HOVER_CHARS)}…` : body
          el.append(pre)
        }
        document.body.append(el)
        pop = el

        // Under the chip, clamped into the viewport.
        const box = chip.getBoundingClientRect()
        const width = el.offsetWidth
        const height = el.offsetHeight
        const left = Math.max(8, Math.min(box.left, window.innerWidth - width - 8))
        const below = box.bottom + 8 + height < window.innerHeight
        el.style.left = `${String(Math.round(left))}px`
        el.style.top = `${String(Math.round(below ? box.bottom + 8 : box.top - 8 - height))}px`
      }

      const onOver = (event) => {
        const chip = chipOf(event.target)
        if (chip === null) return
        window.clearTimeout(hideTimer)
        hideTimer = 0
        if (pop !== null) return
        showTimer = window.setTimeout(() => { showTimer = 0; show(chip) }, HOVER_DELAY_MS)
      }

      const onOut = (event) => {
        const chip = chipOf(event.target)
        if (chip === null) return
        // Moving within the same chip keeps the card up.
        const next = event.relatedTarget
        if (next instanceof Node && chip.contains(next)) return
        window.clearTimeout(showTimer)
        showTimer = 0
        hideTimer = window.setTimeout(() => { hideTimer = 0; hide() }, HOVER_LEAVE_MS)
      }

      // A card anchored to a chip must not survive scrolling out from under it.
      const onScroll = () => { hide() }
      const onDown = () => { hide() }

      document.addEventListener('pointerover', onOver, true)
      document.addEventListener('pointerout', onOut, true)
      document.addEventListener('scroll', onScroll, true)
      document.addEventListener('pointerdown', onDown, true)

      // Per-type icons and tints: stamp chips now and again whenever the
      // editor (re)creates their nodes, so undo and redo stay colored right.
      tagChipKinds()
      let kindObserver = null
      if (typeof MutationObserver === 'function' && document.body !== null) {
        kindObserver = new MutationObserver(() => { tagChipKinds() })
        kindObserver.observe(document.body, { childList: true, subtree: true })
      }
      return () => {
        hide()
        if (kindObserver !== null) kindObserver.disconnect()
        document.removeEventListener('pointerover', onOver, true)
        document.removeEventListener('pointerout', onOut, true)
        document.removeEventListener('scroll', onScroll, true)
        document.removeEventListener('pointerdown', onDown, true)
      }
    }

    /**
     * Resolve the body behind one rendered chip.
     *
     * Two pastes can share a label ("https://github.com/…"), so the label is
     * not an identity. The draft's occurrence list is: it carries each chip's
     * own `ref`, ordered by position, and the DOM puts its chip elements in
     * that same order. The rail publishes the live list on every render.
     * @param {Element} chip the chip host element.
     * @returns {string | null} its body, or null when unknown.
     */
    function readBodyOfChip(chip) {
      const refs = liveChipRefs
      if (refs.length > 0) {
        const all = document.querySelectorAll(`[data-composer-chip="${TEXT_SOURCE}"]`)
        const index = [...all].indexOf(chip)
        if (index >= 0 && index < refs.length) {
          const body = readBody(refs[index])
          if (body !== null) return body
        }
      }
      // Before the rail has published (or for a restored draft), fall back to
      // the insertion-time label index.
      const label = chip.textContent === null ? '' : chip.textContent.trim()
      const id = labelToBody.get(label)
      return id === undefined ? null : readBody(id)
    }

    /**
     * @param {readonly object[]} occurrences draft chip occurrences.
     * @returns {string} a stable key for the current chip set.
     */
    function occurrencesKey(occurrences) {
      return occurrences.map(item => `${String(item?.source)}:${String(item?.ref)}`).join('|')
    }

    /**
     * Batches of freshly added attachments awaiting their inline marker, in
     * add order. The ids only exist after the composer publishes the draft.
     */
    const pendingMarkers = []

    /** Attachment id → the mounted rail's preview opener, set by the rail. */
    let openAttachmentById = null

    /**
     * Open one draft attachment's full preview from outside the rail.
     * @param {string} attachmentId draft attachment id.
     * @returns {boolean} whether a mounted rail handled it.
     */
    function openAttachmentPreview(attachmentId) {
      if (typeof openAttachmentById !== 'function') return false
      return openAttachmentById(String(attachmentId)) === true
    }

    /** Label → body-id fallback for chips whose occurrence list is not yet known. */
    const labelToBody = new Map()

    /** Media chip ref → its label, so a chip can name itself after a reload. */
    const mediaLabels = new Map()

    /**
     * Media chip ref → its 1-based position in the draft, recomputed by the
     * rail on every draft change. Undo and reordering renumber automatically,
     * so a sent marker always names the image the prose points at.
     */
    const mediaOrdinal = new Map()

    /**
     * Sent marker key → the File behind it. Filled when a marker is
     * serialized, i.e. at send time, because the draft's attachments are gone
     * once the message leaves the composer. The blob URL is created lazily and
     * revoked by whoever renders it.
     */
    const sentFiles = new Map()

    /** Hover key of a sent pill → the body its popover shows. */
    const sentBodies = new Map()

    /** Source of stable-per-mount hover keys for sent pills. */
    let sentKeyCursor = 0

    /**
     * Register one sent pill's hover body and hand back its key.
     * @param {{kind: string, label: string, body: string}} entry popover data.
     * @returns {string} the key rendered as the pill's hover attribute.
     */
    function rememberSentBody(entry) {
      sentKeyCursor += 1
      const key = `s${sentKeyCursor}`
      sentBodies.set(key, entry)
      // Transcript lifetime is unbounded; cap the cache by evicting oldest.
      if (sentBodies.size > 300) sentBodies.delete(sentBodies.keys().next().value)
      return key
    }

    /**
     * Media chip ref → the ordinal fixed when the pill was inserted. The draft
     * order can be recounted after a reload, but this value is what the user
     * read when writing "图2", so it must not drift.
     */
    const mediaStableOrdinal = new Map()

    /** Media chip ref → the draft attachment id it marks. */
    const mediaToAttachment = new Map()

    /**
     * Media chip ref → the durable attachment reference the Host minted for it
     * (an uploaded image or file). Only a durable reference can be resolved
     * again from a sent message, because a draft upload receipt dies with the
     * draft.
     */
    const mediaDurable = new Map()

    /**
     * @param {string} ref media chip ref.
     * @returns {object | undefined} the durable reference, when the upload finished.
     */
    function durableOfMedia(ref) {
      return mediaDurable.get(String(ref))
    }

    /**
     * Record the durable reference once the upload reports ready.
     * @param {string} ref media chip ref.
     * @param {object} file durable file or image reference.
     */
    function rememberDurable(ref, file) {
      if (file === undefined || file === null) return
      mediaDurable.set(String(ref), file)
    }

    /** Media chip refs the draft has actually shown at least once. */
    const mediaSeen = new Set()

    /** Latest draft attachments published by the mounted rail, for chip previews. */
    let liveAttachments = []

    /**
     * Resolve one media chip's ref from the draft's occurrence order.
     * @param {Element} chip the rendered chip element.
     * @returns {string | undefined} its chip ref.
     */
    function mediaRefOfChip(chip) {
      const refs = liveMediaRefs
      if (refs.length === 0) return undefined
      const all = document.querySelectorAll(`[data-composer-chip="${MEDIA_SOURCE}"]`)
      const index = [...all].indexOf(chip)
      return index >= 0 && index < refs.length ? refs[index] : undefined
    }

    /** Media chip refs in draft order, published by the mounted rail. */
    let liveMediaRefs = []

    /** File extensions whose pastes read as code rather than prose. */
    const CODE_EXTENSIONS = new Set([
      'go', 'py', 'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'rs', 'c', 'h', 'cpp', 'hpp', 'cc',
      'java', 'kt', 'swift', 'rb', 'php', 'sh', 'bash', 'zsh', 'fish', 'sql', 'json', 'yaml',
      'yml', 'toml', 'xml', 'html', 'htm', 'css', 'scss', 'less', 'lua', 'dart', 'scala',
      'groovy', 'pl', 'pm', 'r', 'm', 'mm', 'vue', 'svelte', 'proto', 'gradle', 'mk', 'ini',
    ])

    /**
     * @param {string} name a file name.
     * @returns {'code' | null} 'code' when the extension marks source.
     */
    function codeKindOfName(name) {
      const ext = String(extensionOf(name) || '').toLowerCase()
      return ext !== '' && CODE_EXTENSIONS.has(ext) ? 'code' : null
    }

    /** Declaration keywords that start a line in real code, rarely in prose. */
    const CODE_LINE_HEAD_RE = /(?:^|\n)[ \t]{0,4}(?:func|function|fn|def|class|struct|enum|impl|trait|interface|import|package|export|const|let|var|return|public|private|protected|static|async|type)\b/gu

    /**
     * Recognize a pasted body that is code. Deterministic first (a fenced
     * block; a JSON-ish whole), then a conservative signal score so raw editor
     * copies count too. Chinese-heavy prose demands a much stronger case,
     * because its punctuation shares nothing with code.
     * @param {string} body pasted text.
     * @returns {'code' | null} 'code' when the body reads as code.
     */
    function codeKindOfBody(body) {
      const text = String(body ?? '')
      const trimmed = text.trim()
      if (trimmed === '') return null
      // A fenced block pasted whole is code, whatever sits inside.
      if (trimmed.startsWith('```')) return 'code'
      // JSON-ish: bracketed from the first character to the last.
      if (/^[[{]/u.test(trimmed) && /[\]}]$/u.test(trimmed)) return 'code'
      const total = Math.max(1, text.length)
      const cjk = (text.match(/[\u4e00-\u9fff]/gu) || []).length
      const prose = cjk / total
      const braces = (text.match(/[;{}]/gu) || []).length
      const operators = (text.match(/=>|::|&&|\|\||===|!==|->/gu) || []).length
      const heads = (text.match(CODE_LINE_HEAD_RE) || []).length
      const colons = (text.match(/[^\s"']:\s*(?:\r?\n|$)/gu) || []).length
      const score = braces + operators * 2 + heads * 2 + colons
      return score >= (prose > 0.2 ? 12 : 4) ? 'code' : null
    }

    /**
     * The content kind one rendered chip stands for: 'link', 'text', 'image',
     * 'video', 'audio' or 'file'. Drives the per-type icon and tint.
     * @param {Element} chip a rendered inline chip.
     * @returns {string | null} the kind, or null when the chip is not ours.
     */
    function chipKindOf(chip) {
      const source = chip.getAttribute('data-composer-chip')
      if (source === MEDIA_SOURCE) {
        const ref = mediaRefOfChip(chip)
        if (ref === undefined) return 'file'
        const attachmentId = attachmentOfMedia(ref)
        const draft = attachmentId === undefined
          ? undefined
          : (Array.isArray(liveAttachments) ? liveAttachments : [])
            .find(item => item !== null && String(item.id) === String(attachmentId))
        if (draft === undefined) return 'file'
        const kind = kindOf(draft)
        if (kind === 'text' || kind === 'file') {
          // A source file attachment is code even when its MIME says text.
          if (codeKindOfName(draft.file?.name) === 'code') return 'code'
        }
        return kind === 'image' || kind === 'video' || kind === 'audio' || kind === 'text' ? kind : 'file'
      }
      if (source === TEXT_SOURCE) {
        const body = readBodyOfChip(chip)
        if (body === null) return 'text'
        if (urlOfBody(body) !== null) return 'link'
        return codeKindOfBody(body) ?? 'text'
      }
      return null
    }

    /**
     * Stamp every mounted chip with its content kind. The chips are DSH's DOM,
     * so a stamp plus CSS is the only way to give each type its own leading
     * icon and border tint.
     */
    function tagChipKinds() {
      const chips = document.querySelectorAll('[data-composer-chip]')
      for (const chip of chips) {
        if (!(chip instanceof Element)) continue
        if (!CHIP_SOURCES.includes(chip.getAttribute('data-composer-chip'))) continue
        const kind = chipKindOf(chip)
        if (kind !== null) chip.setAttribute('data-paste-hub-kind', kind)
      }
    }

    /** @param {string} ref media chip ref @returns {string | undefined} its attachment id. */
    function attachmentOfMedia(ref) {
      return mediaToAttachment.get(String(ref))
    }

    /**
     * Record the pair when a media chip is inserted.
     * @param {string} ref chip ref.
     * @param {string} already the attachment id.
     */
    function rememberMedia(ref, already) {
      mediaToAttachment.set(String(ref), String(already))
    }

    /**
     * Insert one media attachment's inline marker at the caret.
     *
     * The chip is what makes the block part of the prose and part of the
     * editor's undo history; the attachment keeps carrying the bytes. A chip
     * pasted without an attachment (or the reverse) is tolerated: the rail
     * renders attachments, the prose shows chips.
     * @param {object} live current rail props.
     * @param {string} attachmentId draft attachment id.
     * @param {string} label chip label.
     * @returns {string | false} the chip ref, or false when no marker was inserted.
     */
    function insertMediaReference(live, attachmentId, label, ordinal) {
      const actx = live.pasteHubActx
      const actions = live.inputActions
      if (actx === undefined || actions === undefined || typeof actx.bail !== 'function') return false
      const span = actions.captureInsertion()
      if (span === undefined) return false
      const ref = `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
      // The pill is the only thing the draft shows, so the label itself must
      // carry the number: two screenshots named image.png are otherwise
      // indistinguishable when writing "change this one".
      const shown = numberedLabel(label, ordinal)
      try {
        const accepted = actx.bail(actx, 'slash/input-insert-reference', {
          reference: { source: MEDIA_SOURCE, ref, label: shown, appearance: 'file', clipboardText: label },
          span,
        }) === true
        if (!accepted) return false
        rememberMedia(ref, attachmentId)
        mediaLabels.set(ref, label)
        if (typeof ordinal === 'number' && ordinal > 0) mediaStableOrdinal.set(ref, ordinal)
        return ref
      } catch {
        return false
      }
    }

    /** Chip refs in draft order, published by the mounted rail. */
    let liveChipRefs = []

    /**
     * @param {string} ref media chip ref.
     * @returns {string} the chip's clipboard/model text.
     */
    function mediaLabel(ref) {
      return mediaLabels.get(String(ref)) ?? ''
    }

    /**
     * Number a pill so identical file names stay distinguishable in the draft.
     * @param {string} label the file's own name.
     * @returns {string} e.g. "图3 · image.png".
     */
    function numberedLabel(label, ordinal) {
      const n = typeof ordinal === 'number' && ordinal > 0 ? ordinal : 0
      return n > 0 ? c('numberedLabel')(n, label) : label
    }

    /** Next ordinal to hand out within the current paste gesture. */
    let ordinalCursor = 0

    /** Highest ordinal already used by a live chip in this draft. */
    function highestOrdinal() {
      let max = 0
      for (const value of mediaOrdinal.values()) if (value > max) max = value
      for (const value of mediaStableOrdinal.values()) if (value > max) max = value
      return max
    }

    /**
     * The inline marker a sent message carries in place of a media chip —
     * WeChat-style. The model reads it next to the image parts, so "图1" in
     * the prose maps to the first image; the transcript shows the same
     * readable text where the pill sat.
     * @param {string} ref media chip ref.
     * @returns {string} e.g. "[图1：Clipboard_Screenshot.png]".
     */
    function mediaMarker(ref) {
      // Remember the picture while the draft still owns it: the transcript
      // needs it after this message leaves the composer.
      try {
        const attachmentId = attachmentOfMedia(ref)
        const draft = attachmentId === undefined
          ? undefined
          : (Array.isArray(liveAttachments) ? liveAttachments : [])
            .find(item => item !== null && String(item.id) === String(attachmentId))
        const ordinalNow = mediaStableOrdinal.get(String(ref)) ?? mediaOrdinal.get(String(ref)) ?? 0
        if (draft !== undefined && draft.file !== undefined && ordinalNow > 0) {
          const name = draft.file.name || c('file')
          sentFiles.set(c('imageMarker')(ordinalNow, clip(name, 32)), draft.file)
        }
      } catch { /* a missing snapshot only costs the preview */ }
      const label = clip(mediaLabel(ref) || c('file'), 32)
      const ordinal = mediaStableOrdinal.get(String(ref)) ?? mediaOrdinal.get(String(ref))
      return c('imageMarker')(ordinal ?? 0, label)
    }

    /** Matches one serialized media marker, e.g. "[图1：shot-a.png]". */
    const MEDIA_MARKER_RE = /\[(?:图|Image)\s*(\d+)?[：:]\s*([^\]\n]{0,64})\]/gu

    /**
     * Recognize one media marker in a sent message.
     * @param {string} text message text.
     * @param {number} from inclusive search offset.
     * @returns {{start: number, end: number, data: object} | undefined} candidate.
     */
    function nextMediaMarker(text, from) {
      MEDIA_MARKER_RE.lastIndex = from
      const match = MEDIA_MARKER_RE.exec(text)
      if (match === null) return undefined
      return {
        start: match.index,
        end: match.index + match[0].length,
        data: { ordinal: match[1] === undefined ? 0 : Number(match[1]), label: match[2].trim() },
      }
    }

    /** Gives a sent media marker its own pill renderer instead of raw text. */
    const mediaMarkerRule = {
      id: 'pasteHubMarker',
      order: 20,
      match(text, from) {
        const candidate = nextMediaMarker(text, from)
        return candidate === undefined ? undefined : { id: 'pasteHubMarker', ...candidate }
      },
    }

    /**
     * A sent media marker rendered as the same pill the draft uses, so the
     * transcript reads like the composer. The pixels still arrive as an
     * attachment; this is the positional anchor that names which one.
     * @param {object} props `{ node }` from the user-text node slot.
     * @returns {React.ReactNode} the pill.
     */
    function SentMediaPill(props) {
      const data = props.node?.data ?? {}
      const ordinal = typeof data.ordinal === 'number' ? data.ordinal : 0
      const label = typeof data.label === 'string' && data.label !== '' ? data.label : c('file')
      const shown = ordinal > 0 ? `${ordinal}. ${label}` : label
      const key = ordinal > 0 ? c('imageMarker')(ordinal, label) : label
      // Only a picture this session sent can be reopened; anything else stays a
      // plain label rather than a button that does nothing.
      const file = sentFiles.get(key)
      const onClick = file === undefined ? undefined : () => {
        const url = URL.createObjectURL(file)
        showImageDialog(url, label, () => { URL.revokeObjectURL(url) })
      }
      return h('span', {
        [ATTR]: 'sentmarker',
        [`${ATTR}-hoverkey`]: key,
        [ATTR + '-clickable']: file === undefined ? undefined : '1',
        role: file === undefined ? undefined : 'button',
        tabIndex: file === undefined ? undefined : 0,
        title: file === undefined ? key : `${key}\n${c('clickToView')}`,
        onClick,
        onKeyDown: onClick === undefined ? undefined : (event) => {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onClick() }
        },
      },
        h('span', { [ATTR]: 'sentmarkericon' }, h(Glyph.image)),
        h('span', { [ATTR]: 'sentmarkerlabel' }, shown),
      )
    }

    /**
     * The envelope one sent message carries for a pasted text: a readable
     * header naming it, the full body for the model, and a close token. The
     * user-text rule below collapses the whole envelope into one pill for the
     * reader, so the transcript matches the composer while the model still
     * receives every character of the body.
     * @param {string} ref text chip ref.
     * @returns {string | null} the envelope, or null when the body is gone.
     */
    function textEnvelope(ref) {
      const body = readBody(ref)
      if (body === null) return null
      const link = urlOfBody(body)
      if (link !== null) return `[${c('pasteLinkOpen')}：${link}]`
      const open = codeKindOfBody(body) === 'code' ? c('pasteCodeOpen') : c('pasteTextOpen')
      const label = clip(firstLine(body), 24) || c('text')
      return `[${open}：${label}]\n${body}\n[/${open}]`
    }

    /** Matches one whole paste envelope, header through close token. */
    const PASTE_ENVELOPE_RE = /\[((?:粘贴文本|Paste text|粘贴代码|Paste code))：([^\]\n]{0,64})\]\r?\n([\s\S]*?)\r?\n\[\/(?:粘贴文本|Paste text|粘贴代码|Paste code)\]/gu

    /**
     * Recognize one paste envelope in a sent message.
     * @param {string} text message text.
     * @param {number} from inclusive search offset.
     * @returns {{start: number, end: number, data: object} | undefined} candidate.
     */
    function nextPasteEnvelope(text, from) {
      PASTE_ENVELOPE_RE.lastIndex = from
      const match = PASTE_ENVELOPE_RE.exec(text)
      if (match === null) return undefined
      const head = match[1]
      const code = head.includes('代码') || head.includes('code')
      return {
        start: match.index,
        end: match.index + match[0].length,
        data: { kind: code ? 'code' : 'text', label: match[2].trim(), body: match[3] },
      }
    }

    /** Gives a sent paste envelope its pill renderer instead of a text wall. */
    const pasteEnvelopeRule = {
      id: 'pasteHubText',
      order: 21,
      match(text, from) {
        const candidate = nextPasteEnvelope(text, from)
        return candidate === undefined ? undefined : { id: 'pasteHubText', ...candidate }
      },
    }

    /** Matches one self-contained link marker, e.g. "[链接：https://…]". */
    const LINK_MARKER_RE = /\[(?:链接|Link)：(https?:\/\/[^\]\s]{1,512})\]/gu

    /**
     * Recognize one link marker in a sent message.
     * @param {string} text message text.
     * @param {number} from inclusive search offset.
     * @returns {{start: number, end: number, data: object} | undefined} candidate.
     */
    function nextLinkMarker(text, from) {
      LINK_MARKER_RE.lastIndex = from
      const match = LINK_MARKER_RE.exec(text)
      if (match === null) return undefined
      return {
        start: match.index,
        end: match.index + match[0].length,
        data: { kind: 'link', label: match[1], url: match[1] },
      }
    }

    /** Matches one Markdown blockquote run — what a serialized quote becomes. */
    const QUOTE_BLOCK_RE = /(?:^|\n)((?: {0,3}>[^\n]*)(?:\n {0,3}>[^\n]*)*)/gu

    /**
     * Recognize one quoted block in a sent message. DSH serializes every
     * composer quote with `formatQuoteText` (each line gains "> "), so a run
     * of such lines IS a quote, whatever originally created it.
     * @param {string} text message text.
     * @param {number} from inclusive search offset.
     * @returns {{start: number, end: number, data: object} | undefined} candidate.
     */
    function nextQuoteBlock(text, from) {
      QUOTE_BLOCK_RE.lastIndex = from
      for (let match = QUOTE_BLOCK_RE.exec(text); match !== null; match = QUOTE_BLOCK_RE.exec(text)) {
        const block = match[1]
        const start = match.index + (match[0].startsWith('\n') ? 1 : 0)
        const body = block
          .split(/\r\n?|\n/u)
          .map(line => line.replace(/^ {0,3}>[ \t]?/u, ''))
          .join('\n')
          .replace(/\n+$/u, '')
        // A block that decodes to nothing is not a quote worth a pill.
        if (body.trim() === '') continue
        const first = body.split(/\r\n?|\n/u).find(line => line.trim() !== '') ?? ''
        return {
          start,
          end: start + block.length,
          data: { kind: 'quote', label: clip(first, 24) || c('text'), body },
        }
      }
      return undefined
    }

    /** Gives a sent quote block its pill renderer instead of a text wall. */
    const quoteBlockRule = {
      id: 'pasteHubQuote',
      // The shipped dsh-message-quotes rule (id 'quote') also claims blockquote
      // runs, at order -10. Same-start candidates resolve to the lower order,
      // so anything above -10 never renders: this must sit below it.
      order: -11,
      match(text, from) {
        const candidate = nextQuoteBlock(text, from)
        return candidate === undefined ? undefined : { id: 'pasteHubQuote', ...candidate }
      },
    }

    /** Gives a sent link marker its pill renderer. */
    const pasteLinkRule = {
      id: 'pasteHubLink',
      order: 22,
      match(text, from) {
        const candidate = nextLinkMarker(text, from)
        return candidate === undefined ? undefined : { id: 'pasteHubLink', ...candidate }
      },
    }

    /**
     * A sent text, code or link envelope rendered as the same pill the draft
     * uses. Clicking reopens the full body in the preview dialog.
     * @param {object} props `{ node }` from the user-text node slot.
     * @returns {React.ReactNode} the pill.
     */
    function SentTextPill(props) {
      const data = props.node?.data ?? {}
      const kind = data.kind === 'code' || data.kind === 'link' || data.kind === 'quote' ? data.kind : 'text'
      const label = typeof data.label === 'string' && data.label !== '' ? data.label : c('text')
      const body = kind === 'link' ? String(data.url ?? label) : String(data.body ?? label)
      const icon = kind === 'code' ? Glyph.code : kind === 'link' ? Glyph.link : kind === 'quote' ? Glyph.quote : Glyph.doc
      const hoverKey = rememberSentBody({ kind, label, body })
      return h('span', {
        [ATTR]: 'sentpill',
        'data-kind': kind,
        [`${ATTR}-hoverkey`]: hoverKey,
        role: 'button',
        tabIndex: 0,
        title: `${label}\n${c('clickToView')}`,
        onClick: () => { showTextPreview(body) },
        onKeyDown: (event) => {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); showTextPreview(body) }
        },
      },
        h('span', { [ATTR]: 'sentpillicon' }, h(icon)),
        h('span', { [ATTR]: 'sentpilllabel' }, label),
      )
    }

    /** Tags whose rendering carries markdown meaning worth restoring. */
    const MD_SHAPE_TAGS = new Set([
      'PRE', 'CODE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'STRONG', 'B', 'EM', 'I',
      'A', 'UL', 'OL', 'LI', 'BLOCKQUOTE',
    ])

    /** Tags that start a new block in reconstructed markdown. */
    const MD_BLOCK_TAGS = new Set([
      'P', 'DIV', 'SECTION', 'ARTICLE', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE',
      'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'FIGURE', 'FIGCAPTION', 'TABLE', 'TR',
    ])

    /**
     * @param {Node} node any DOM node.
     * @returns {string} its text content, stub-tolerant.
     */
    function mdTextOf(node) {
      if (node === null || typeof node !== 'object') return ''
      if (node.nodeType === 3) return String(node.data ?? '')
      if (node.nodeType !== 1) return ''
      const kids = node.childNodes === undefined ? (node.children ?? []) : [...node.childNodes]
      return kids.map(mdTextOf).join('')
    }

    /**
     * Whether a selection is worth a "copy source" affordance: it must contain
     * at least one element whose rendering loses markdown syntax.
     * @param {Node} node root of the cloned selection.
     * @returns {boolean} whether any markdown shape is present.
     */
    function hasMarkdownShapes(node) {
      if (node === null || typeof node !== 'object') return false
      if (node.nodeType === 3 || node.nodeType !== 1) return false
      if (MD_SHAPE_TAGS.has(node.tagName)) return true
      const kids = node.childNodes === undefined ? (node.children ?? []) : [...node.childNodes]
      return kids.some(hasMarkdownShapes)
    }

    /**
     * Reconstruct inline markdown from a rendered node.
     * @param {Node} node rendered inline content.
     * @returns {string} markdown with markers restored.
     */
    function mdInline(node) {
      if (node === null || typeof node !== 'object') return ''
      if (node.nodeType === 3) return String(node.data ?? '')
      if (node.nodeType !== 1) return ''
      const tag = node.tagName
      const kids = node.childNodes === undefined ? (node.children ?? []) : [...node.childNodes]
      const inner = kids.map(mdInline).join('')
      if (tag === 'STRONG' || tag === 'B') return inner.trim() === '' ? '' : `**${inner}**`
      if (tag === 'EM' || tag === 'I') return inner.trim() === '' ? '' : `*${inner}*`
      if (tag === 'CODE') return inner === '' ? '' : '`' + inner + '`'
      if (tag === 'A') {
        const href = typeof node.getAttribute === 'function' ? (node.getAttribute('href') ?? '') : ''
        return href === '' || inner === '' ? inner : `[${inner}](${href})`
      }
      if (tag === 'BR') return '\n'
      return inner
    }

    /**
     * Reconstruct block markdown from a cloned selection fragment.
     * @param {Node} node root to serialize.
     * @param {number} depth list nesting depth.
     * @returns {string} markdown source.
     */
    function mdBlock(node, depth = 0) {
      if (node === null || typeof node !== 'object') return ''
      if (node.nodeType === 3) return String(node.data ?? '')
      if (node.nodeType !== 1) return ''
      const tag = node.tagName
      const kids = node.childNodes === undefined ? (node.children ?? []) : [...node.childNodes]
      if (tag === 'PRE') {
        const code = kids.find(k => k !== null && typeof k === 'object' && k.nodeType === 1 && k.tagName === 'CODE')
        const lang = code !== undefined && typeof code.className === 'string'
          ? (/language-([\w+#.-]+)/u.exec(code.className)?.[1] ?? '')
          : ''
        const text = mdTextOf(node).replace(/\n$/u, '')
        return '```' + lang + '\n' + text + '\n' + '```'
      }
      if (/^H[1-6]$/u.test(tag)) {
        const level = '#'.repeat(Number(tag.slice(1)))
        return `${level} ${kids.map(mdInline).join('').replace(/\s+/gu, ' ').trim()}`
      }
      if (tag === 'BLOCKQUOTE') {
        const body = kids.map(k => mdBlock(k, depth)).filter(p => p.trim() !== '').join('\n\n')
        return body.split('\n').map(line => (line === '' ? '>' : `> ${line}`)).join('\n')
      }
      if (tag === 'UL' || tag === 'OL') {
        const items = kids.filter(k => k !== null && typeof k === 'object' && k.nodeType === 1 && k.tagName === 'LI')
        return items.map((item, index) => {
          const bullet = tag === 'OL' ? `${index + 1}. ` : '- '
          return '  '.repeat(depth) + bullet + mdBlock(item, depth + 1).replace(/\n\n+/gu, '\n').trim()
        }).join('\n')
      }
      if (tag === 'LI') {
        const nested = kids.filter(k => k.nodeType === 1 && (k.tagName === 'UL' || k.tagName === 'OL'))
        const own = kids.filter(k => !(k.nodeType === 1 && (k.tagName === 'UL' || k.tagName === 'OL')))
        const head = own.map(mdInline).join('').replace(/\s+/gu, ' ').trim()
        const sub = nested.map(k => mdBlock(k, depth)).join('\n')
        return sub === '' ? head : `${head}\n${sub}`
      }
      // Inline runs stay glued; only nested blocks earn blank-line breaks.
      const segments = []
      let inlineRun = ''
      const flush = () => {
        if (inlineRun.trim() !== '') segments.push(inlineRun.trim())
        inlineRun = ''
      }
      for (const kid of kids) {
        const isBlock = kid !== null && typeof kid === 'object' && kid.nodeType === 1
          && MD_BLOCK_TAGS.has(kid.tagName)
        if (isBlock) {
          flush()
          const part = mdBlock(kid, depth)
          if (part.trim() !== '') segments.push(part)
        } else {
          inlineRun += mdInline(kid)
        }
      }
      flush()
      return segments.join('\n\n')
    }

    /**
     * The transcript's quote trigger, re-rendered as this plugin's toolbar.
     * Registered under the same key as the shipped dsh-message-quotes action
     * at a lower priority, so the chat surface shows one cohesive bar:
     * 引用 plus, when the selection carries rendered markdown shapes,
     * 复制源码 to its right.
     * @param {object} props slot props: readText, clearSelection, dismiss,
     *   inputActions, useSession.
     * @returns {React.ReactNode} the inline toolbar.
     */
    function TranscriptQuoteBar(props) {
      const { dismiss, readText, clearSelection, inputActions, useSession } = props
      const enabled = typeof useSession === 'function'
        ? useSession(session => session !== undefined && session !== null
          && session.removed !== true
          && (session.subagent === null || session.subagent === undefined
            || session.subagent.address.mode === 'continuable'))
        : true
      useEffect(() => {
        if (!enabled && typeof dismiss === 'function') dismiss()
      }, [enabled, dismiss])
      if (!enabled) return null
      const [copyState, setCopyState] = useState('idle')
      const resetRef = useRef(0)
      useEffect(() => () => { window.clearTimeout(resetRef.current) }, [])
      // The selection that armed this trigger, read once per mount.
      const markdown = useMemo(() => {
        try {
          const sel = document.getSelection()
          if (sel === null || sel.rangeCount === 0) return null
          const fragment = sel.getRangeAt(0).cloneContents()
          if (fragment === null || !hasMarkdownShapes(fragment)) return null
          const source = mdBlock(fragment).replace(/\n{3,}/gu, '\n\n').trim()
          return source === '' ? null : source
        } catch {
          return null
        }
      }, [])
      const onQuote = () => {
        const text = typeof readText === 'function' ? readText() : null
        if (text === null || text === undefined) {
          if (typeof dismiss === 'function') dismiss()
          return
        }
        if (inputActions?.insertQuote?.(text) !== true) return
        try { clearSelection?.() } catch { /* the selection may already be gone */ }
        if (typeof dismiss === 'function') dismiss()
      }
      const onCopy = async () => {
        if (copyState === 'busy') return
        setCopyState('busy')
        // Restored source when shapes exist; the projected selection text
        // otherwise — copying always does something useful.
        const plain = typeof readText === 'function' ? readText() : null
        const payload = markdown ?? plain ?? String(document.getSelection()?.toString() ?? '')
        const ok = payload.trim() === '' ? false : await copyText(payload)
        setCopyState(ok ? 'done' : 'failed')
        window.clearTimeout(resetRef.current)
        resetRef.current = window.setTimeout(() => { setCopyState('idle') }, 1600)
      }
      const icon = (kind) => kind === 'quote'
        ? h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' }, h('path', { d: 'M11 6H7a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1h3v1a4 4 0 0 1-4 4' }), h('path', { d: 'M20 6h-4a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1h3v1a4 4 0 0 1-4 4' }))
        : h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' }, h('path', { d: 'M16 18l6-6-6-6' }), h('path', { d: 'M8 6l-6 6 6 6' }))
      const button = (kind, label, onClick, state, plainGlyph = false) => h('button', {
        type: 'button',
        [ATTR]: 'selbtn',
        'data-kind': kind,
        'data-state': state === 'idle' ? undefined : state,
        'aria-label': label,
        title: label,
        onClick,
      }, plainGlyph
        ? h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' }, h('rect', { x: 9, y: 9, width: 11, height: 11, rx: 2 }), h('path', { d: 'M5 15V5a2 2 0 0 1 2-2h8' }))
        : icon(kind), h('span', null, label))
      const hasSource = markdown !== null
      return h('div', { [ATTR]: 'selbar', [ATTR + '-inline']: '' },
        button('quote', c('quoteSelection'), onQuote, 'idle'),
        h('span', { [ATTR]: 'seldiv' }),
        button('copy', copyState === 'done' ? c('copied') : (hasSource ? c('copySource') : c('copy')), onCopy, copyState, hasSource),
      )
    }

    /**
     * One floating toolbar for a text selection:
     *   - 引用 (quote into the composer) — for selections inside the right
     *     sidebar's document preview, where DSH ships no trigger;
     *   - 复制源码 (copy the markdown source) — wherever the selection
     *     contains rendered markdown shapes, without touching the composer.
     * The copy button sits to the right of quote, per the requested order.
     * @param {{current: object}} liveRef the rail's live props (inputActions).
     * @returns {() => void} disposer.
     */
    function installSidebarQuote(liveRef) {
      let bar = null
      let resetTimer = 0
      const hide = () => {
        if (bar !== null) {
          bar.remove()
          bar = null
        }
        window.clearTimeout(resetTimer)
        resetTimer = 0
      }
      const elementOf = (node) => {
        if (node === null || typeof node !== 'object') return null
        return node.nodeType === 1 ? node : (node.parentElement ?? null)
      }
      const context = () => {
        const sel = document.getSelection()
        if (sel === null || sel.isCollapsed || sel.rangeCount === 0) return null
        const range = sel.getRangeAt(0)
        const el = elementOf(range.commonAncestorContainer)
        if (el === null || typeof el.closest !== 'function') return null
        // The text preview dialog is whitelisted: its body is already the raw
        // source, so quoting and verbatim copying both make sense there.
        const inDialog = el.closest('[data-paste-hub="textscrim"]') !== null
        // The composer, native controls and this plugin's own surfaces keep
        // their own behaviors.
        if (el.closest('[data-composer-card], input, textarea, select') !== null) return null
        if (!inDialog && el.closest(`[${ATTR}]`) !== null) return null
        const text = String(sel.toString() ?? '')
        if (text.trim() === '') return null
        // Panel level, not renderer level: every sidebar-right surface —
        // docked or floating, any preview renderer, terminal, browser, file
        // tree — carries one of these, so the toolbar follows the panel
        // wherever a plugin like dsh-float-preview re-hosts it, and any
        // future renderer works without per-case code.
        const inPreview = el.closest(
          '[data-document-preview], [data-sidebar-right-panel], [data-dockkit-pane], [data-dockkit-float]',
        ) !== null
        let markdown = null
        if (!inDialog) {
          try {
            const fragment = range.cloneContents()
            if (fragment !== null && hasMarkdownShapes(fragment)) {
              const source = mdBlock(fragment).replace(/\n{3,}/gu, '\n\n').trim()
              if (source !== '') markdown = source
            }
          } catch { /* a selection that cannot be cloned has no source form */ }
        }
        // Preview and dialog only: the transcript's toolbar is the slot bar
        // above, and allowing both would float two bars over one selection.
        if (!inPreview && !inDialog) return null
        return { text, markdown, inPreview, inDialog, rect: range.getBoundingClientRect() }
      }
      const makeButton = (kind, label, onClick) => {
        const btn = document.createElement('button')
        btn.setAttribute('data-paste-hub', 'selbtn')
        btn.setAttribute('data-kind', kind)
        btn.setAttribute('type', 'button')
        btn.setAttribute('aria-label', label)
        btn.title = label
        const icon = kind === 'quote'
          ? '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M11 6H7a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1h3v1a4 4 0 0 1-4 4"/><path d="M20 6h-4a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1h3v1a4 4 0 0 1-4 4"/></svg>'
          : (label === c('copy')
            ? '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/></svg>'
            : '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M16 18l6-6-6-6"/><path d="M8 6l-6 6 6 6"/></svg>')
        btn.innerHTML = `${icon}<span>${label}</span>`
        btn.addEventListener('click', (event) => {
          event.stopPropagation()
          event.preventDefault()
          onClick(event)
        })
        return btn
      }
      const show = () => {
        const found = context()
        if (found === null) { hide(); return }
        const actions = liveRef.current?.inputActions
        const canQuote = (found.inPreview === true || found.inDialog === true)
          && actions !== undefined && typeof actions.insertQuote === 'function'
        // In the preview the copy button always shows: rendered content gets
        // its source restored, everything else copies as plain text. Outside
        // the preview, copying only earns a button when it restores something.
        const canCopy = found.markdown !== null || found.inPreview === true || found.inDialog === true
        if (!canQuote && !canCopy) { hide(); return }
        hide()
        bar = document.createElement('div')
        bar.setAttribute('data-paste-hub', 'selbar')
        bar.setAttribute('role', 'toolbar')
        if (canQuote) {
          bar.append(makeButton('quote', c('quoteSelection'), () => {
            const current = context()
            hide()
            try { document.getSelection()?.removeAllRanges() } catch { /* nothing selected */ }
            if (current === null) return
            actions.insertQuote(current.text)
          }))
        }
        if (canCopy) {
          if (canQuote) {
            const divider = document.createElement('span')
            divider.setAttribute('data-paste-hub', 'seldiv')
            bar.append(divider)
          }
          const copyBtn = makeButton('copy', found.markdown === null ? c('copy') : c('copySource'), async () => {
            const current = context()
            if (current === null) { hide(); return }
            const ok = await copyText(current.markdown ?? current.text)
            if (copyBtn.removed !== true) {
              copyBtn.setAttribute('data-state', ok ? 'done' : 'failed')
              const label = copyBtn.querySelector('span')
              if (label !== null) label.textContent = ok ? c('copied') : c('copyFailed')
            }
            window.clearTimeout(resetTimer)
            resetTimer = window.setTimeout(hide, 1600)
          })
          bar.append(copyBtn)
        }
        document.body.append(bar)
        place(found)
      }
      const place = (found) => {
        const box = found.rect
        const width = bar.offsetWidth
        const left = Math.max(8, Math.min(box.left, window.innerWidth - width - 8))
        bar.style.left = `${String(Math.round(left))}px`
        bar.style.top = `${String(Math.round(Math.max(8, box.top - 38)))}px`
      }
      const onUp = () => { window.setTimeout(show, 0) }
      const onChange = () => {
        const sel = document.getSelection()
        if (sel === null || sel.isCollapsed) hide()
      }
      const onScroll = () => {
        // A scroll anywhere used to hide the bar outright, which a float
        // panel's settling scroll exploited to kill it right after the
        // selection. Follow the selection instead: reseat the bar while the
        // selection lives, hide once it is gone.
        if (bar === null) return
        const current = context()
        if (current === null) { hide(); return }
        place(current)
      }
      const onKey = (event) => { if (event.key === 'Escape') hide() }
      document.addEventListener('pointerup', onUp, true)
      document.addEventListener('selectionchange', onChange, true)
      document.addEventListener('scroll', onScroll, true)
      document.addEventListener('keydown', onKey, true)
      return () => {
        hide()
        document.removeEventListener('pointerup', onUp, true)
        document.removeEventListener('selectionchange', onChange, true)
        document.removeEventListener('scroll', onScroll, true)
        document.removeEventListener('keydown', onKey, true)
      }
    }

    /**
     * Open one image in the full preview dialog from a transcript pill.
     * @param {string} url object URL owned by the caller.
     * @param {string} label the file name.
     * @param {() => void} release revokes the URL when the dialog closes.
     */
    function showImageDialog(url, label, release) {
      const existing = document.querySelector('[data-paste-hub="textscrim"]')
      if (existing !== null) existing.remove()
      const scrim = document.createElement('div')
      scrim.setAttribute('data-paste-hub', 'textscrim')
      Object.assign(scrim.style, {
        position: 'fixed', inset: '0', zIndex: '59', display: 'flex',
        alignItems: 'center', justifyContent: 'center', padding: '6vh 5vw',
        background: 'rgba(0,0,0,.62)',
      })
      const panel = document.createElement('div')
      panel.setAttribute('data-paste-hub', 'panel')
      panel.setAttribute('role', 'dialog')
      panel.setAttribute('aria-modal', 'true')
      const head = document.createElement('div')
      head.setAttribute('data-paste-hub', 'panelhead')
      const title = document.createElement('span')
      title.setAttribute('data-paste-hub', 'paneltitle')
      title.textContent = label
      const close = document.createElement('button')
      close.setAttribute('data-paste-hub', 'close')
      close.setAttribute('type', 'button')
      close.setAttribute('aria-label', c('closePreview'))
      close.title = c('closePreview')
      close.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>'
      head.append(title, close)
      const img = document.createElement('img')
      img.setAttribute('data-paste-hub', 'media')
      img.src = url
      img.alt = label
      panel.append(head, img)
      scrim.append(panel)
      const dismiss = () => {
        document.removeEventListener('keydown', onKey, true)
        scrim.remove()
        try { release() } catch { /* the URL may already be gone */ }
      }
      const onKey = (event) => { if (event.key === 'Escape') { event.preventDefault(); dismiss() } }
      close.addEventListener('click', (event) => { event.stopPropagation(); dismiss() })
      scrim.addEventListener('click', (event) => { if (event.target === scrim) dismiss() })
      document.addEventListener('keydown', onKey, true)
      document.body.append(scrim)
    }

    /**
     * Recognize a paste that is exactly one web link.
     *
     * The ^https?:// anchor is the whole security story: it admits only
     * http/https and keeps scheme-bearing dangers (javascript:, data:) out.
     * No `new URL` here so the same code runs wherever the plugin loads.
     * @param {string} body pasted text.
     * @returns {string | null} the trimmed link, or null for any other body.
     */
    function urlOfBody(body) {
      const text = String(body ?? '').trim()
      if (!/^https?:\/\/\S+$/u.test(text)) return null
      return text
    }

    /**
     * Open one pasted body in a standalone dialog. The chip click path uses it;
     * the body outlives the composer, so it needs no attachment.
     * @param {string} body pasted text.
     */
    function showTextPreview(body) {
      const existing = document.querySelector('[data-paste-hub="textscrim"]')
      if (existing !== null) existing.remove()
      const scrim = document.createElement('div')
      scrim.setAttribute('data-paste-hub', 'textscrim')
      Object.assign(scrim.style, {
        position: 'fixed', inset: '0', zIndex: '59', display: 'flex',
        alignItems: 'center', justifyContent: 'center', padding: '6vh 5vw',
        background: 'rgba(0,0,0,.62)',
      })
      const panel = document.createElement('div')
      panel.setAttribute('data-paste-hub', 'panel')
      panel.setAttribute('role', 'dialog')
      panel.setAttribute('aria-modal', 'true')
      const head = document.createElement('div')
      head.setAttribute('data-paste-hub', 'panelhead')
      const title = document.createElement('span')
      title.setAttribute('data-paste-hub', 'paneltitle')
      // The body below is the content; titling it with its own first line
      // would show that line twice. The empty flex title keeps the actions
      // right-aligned.
      title.textContent = ''
      // A plain-DOM dialog: build the same copy affordance by hand.
      const copy = document.createElement('button')
      copy.setAttribute('data-paste-hub', 'copy')
      copy.setAttribute('type', 'button')
      copy.setAttribute('aria-label', c('copyText'))
      copy.title = c('copyText')
      copy.innerHTML = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/></svg><span>${c('copyText')}</span>`
      copy.addEventListener('click', async (event) => {
        event.stopPropagation()
        const ok = await copyText(body)
        copy.setAttribute('data-state', ok ? 'done' : 'failed')
        const label = copy.querySelector('span')
        if (label !== null) label.textContent = ok ? c('copied') : c('copyFailed')
        window.setTimeout(() => {
          copy.setAttribute('data-state', 'idle')
          if (label !== null) label.textContent = c('copyText')
        }, 1600)
      })
      // A pure-link paste offers the browser exit, WeChat-style: right in the
      // head, before the copy control.
      const link = urlOfBody(body)
      let openBtn = null
      if (link !== null) {
        openBtn = document.createElement('button')
        openBtn.setAttribute('data-paste-hub', 'open')
        openBtn.setAttribute('type', 'button')
        openBtn.setAttribute('aria-label', c('openInBrowser'))
        openBtn.title = c('openInBrowser')
        openBtn.innerHTML = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M14 3h7v7"/><path d="M21 3l-9 9"/></svg><span>${c('openInBrowser')}</span>`
        openBtn.addEventListener('click', (event) => {
          event.stopPropagation()
          // DSH's own convention for leaving the app: every shipped surface
          // opens external links exactly like this.
          try { window.open(link, '_blank', 'noopener,noreferrer') } catch { /* a blocked opener is already the default */ }
        })
      }
      head.append(title, ...(openBtn !== null ? [openBtn] : []), copy)
      const pre = document.createElement('pre')
      pre.setAttribute('data-paste-hub', 'text')
      pre.textContent = body
      panel.append(head, pre)
      scrim.append(panel)
      const close = () => {
        document.removeEventListener('keydown', onKey, true)
        scrim.remove()
      }
      const onKey = (event) => { if (event.key === 'Escape') { event.preventDefault(); close() } }
      scrim.addEventListener('click', (event) => { if (event.target === scrim) close() })
      document.addEventListener('keydown', onKey, true)
      document.body.append(scrim)
    }

    return {
      inject,
      apply,
      // Test seams: pure logic plus the presentation parts a stub renderer drives.
      __internals: {
        shouldFold, textFile, kindOf, sizeText, extensionOf, limitsOf, clip,
        Block, HoverPop, CopyButton, Preview, copyText, copyBlob,
        showTextPreview, urlOfBody, chipKindOf, tagChipKinds,
        codeKindOfBody, codeKindOfName, firstLine,
        mediaMarkerRule, SentMediaPill, nextMediaMarker,
        textEnvelope, pasteEnvelopeRule, pasteLinkRule, quoteBlockRule, SentTextPill,
        sentFiles, sentBodies, installSidebarQuote, mdBlock, hasMarkdownShapes,
        TranscriptQuoteBar,
      },
    }
  },
})
