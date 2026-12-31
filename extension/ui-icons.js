/* Precision CAD & circuit-review vector icon system (24x24 optical grid). */
((root)=>{
  'use strict';
  const paths={
    'rotate-cw':'M21 12a9 9 0 1 1-2.64-6.36L21 8 M21 3v5h-5',
    'rotate-ccw':'M3 12a9 9 0 1 0 2.64-6.36L3 8 M3 3v5h5',
    'net-instances':'M4 4a1.5 1.5 0 0 1 1.5-1.5h4A1.5 1.5 0 0 1 11 4v4a1.5 1.5 0 0 1-1.5 1.5h-4A1.5 1.5 0 0 1 4 8z M13 4a1.5 1.5 0 0 1 1.5-1.5h4A1.5 1.5 0 0 1 20 4v4a1.5 1.5 0 0 1-1.5 1.5h-4A1.5 1.5 0 0 1 13 8z M8.5 16a1.5 1.5 0 0 1 1.5-1.5h4a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1-1.5 1.5h-4A1.5 1.5 0 0 1 8.5 20z M7.5 9.5V12h9V9.5 M12 12v2.5',
    'native-kicad':'M5 3h5a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H8v10h2a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z M14 8.5l6 3.5-6 3.5z',
    'review-request':'M5 3a2 2 0 1 0 0 4 2 2 0 1 0 0-4 M5 7v10 M5 17a2 2 0 1 0 0 4 2 2 0 1 0 0-4 M18 17a2 2 0 1 0 0 4 2 2 0 1 0 0-4 M18 17V9a4 4 0 0 0-4-4h-3 M14 2l-3 3 3 3',
    repository:'M6 3a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z M6 8v8 M6 16a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z M18 4a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z M18 9v2a4 4 0 0 1-4 4H8.5',
    dashboard:'M4 4a1.5 1.5 0 0 1 1.5-1.5h4A1.5 1.5 0 0 1 11 4v4a1.5 1.5 0 0 1-1.5 1.5h-4A1.5 1.5 0 0 1 4 8z M13 4a1.5 1.5 0 0 1 1.5-1.5h4A1.5 1.5 0 0 1 20 4v4a1.5 1.5 0 0 1-1.5 1.5h-4A1.5 1.5 0 0 1 13 8z M4 13a1.5 1.5 0 0 1 1.5-1.5h4A1.5 1.5 0 0 1 11 13v7a1.5 1.5 0 0 1-1.5 1.5h-4A1.5 1.5 0 0 1 4 20z M13 16a1.5 1.5 0 0 1 1.5-1.5h4A1.5 1.5 0 0 1 20 16v4a1.5 1.5 0 0 1-1.5 1.5h-4A1.5 1.5 0 0 1 13 20z',
    draftsman:'M5 3h10l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M15 3v5h5 M7 15h10 M8 13v4 M16 13v4 M7 8h5',
    'fast-pi':'M4 6h16 M4 18h16 M13 6l-3 6h4l-3 6',
    'fast-si':'M3 8c2.5-3.5 5-3.5 7.5 0s5 3.5 7.5 0 M3 16c2.5-3.5 5-3.5 7.5 0s5 3.5 7.5 0 M11 10.5l2 3 M14 10.5l2 3',
    power:'M13 2.5 5.5 13h5.5l-1 8.5L18.5 11H13z',
    download:'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M12 3v12 M7.5 10.5 12 15l4.5-4.5',
    history:'M3 12a9 9 0 1 0 2.64-6.36L3 8 M3 3v5h5 M12 7v5l3.5 2',
    analytics:'M4 4v15a1 1 0 0 0 1 1h15 M8 16v-4 M12 16V8 M16 16v-6 M20 16v-9',
    star:'m12 2.8 2.84 5.75 6.35.92-4.6 4.48 1.09 6.32L12 17.28l-5.68 2.99 1.09-6.32-4.6-4.48 6.35-.92z',
    bookmark:'M6 4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v17l-6-3.8L6 21z',
    folder:'M3 7a2 2 0 0 1 2-2h4.2a2 2 0 0 1 1.6.8l1.2 1.7H19a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
    cloud:'M6.5 19a4.5 4.5 0 0 1-.8-8.93A6 6 0 0 1 17.4 8.5a4.25 4.25 0 0 1 .85 8.42 M12 12v8 M9 17l3 3 3-3',
    account:'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M5 20a7 7 0 0 1 14 0',
    menu:'M4 6.5h16 M4 12h16 M4 17.5h16',
    'revision-datum':'M3 19h18 M12 5l-6 14h12z M12 3v2 M10 15h4',
    'revision-review':'M4 5h12v5 M4 5v14h5 M14 15l2 2 4-5 M17 9a6 6 0 1 0 0 12 6 6 0 0 0 0-12z',
    'design-delta':'M10 4H4v14h5 M14 6h6v14h-6 M12 8l-5 8h10z',
    'design-sheet':'M5 3h14v18H5z M7 10h2l2-3v6l-2 3H7 M11 10h5m0-2v4 M14 17h3',
    'split-view':'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z M12 5v14',
    more:'M4 12h.1 M12 12h.1 M20 12h.1',
    compare:'M6 4v16 M18 4v16 M3.5 7.5 6 5l2.5 2.5 M15.5 16.5 18 19l2.5-2.5 M9 12h6',
    refresh:'M20 5v5h-5 M4 19v-5h5 M5.6 9A7.5 7.5 0 0 1 18.5 7.2L20 10 M18.4 15A7.5 7.5 0 0 1 5.5 16.8L4 14',
    send:'m21 3-6.5 18-3.5-7.5L3.5 10z M21 3 11 13.5',
    'chevron-down':'M5 9l7 7 7-7',
    back:'M19 12H5 M11 6l-6 6 6 6',
    forward:'M5 12h14 M13 6l6 6-6 6',
    up:'M12 19V5 M6 11l6-6 6 6',
    home:'m3 10.5 9-7.5 9 7.5 M5 9.2V19a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9.2 M9.5 21v-6.5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1V21',
    gear:'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
    rules:'m10.3 3.9-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3.1l-8-14a2 2 0 0 0-3.4 0z M12 9v4.5 M12 17h.01',
    erc:'M3 12h3.5l2.5-6 4 12 2.5-6H21 M17.5 4.5l3 3m0-3-3 3',
    drc:'M4 6a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z M13 15a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2z M11 8.5h4.5L17 10v3 M7 16h3m-1.5-1.5v3',
    eye:'M2.2 12S5.8 5.5 12 5.5 21.8 12 21.8 12 18.2 18.5 12 18.5 2.2 12 2.2 12z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
    'eye-off':'M3 3l18 18 M10.6 10.6a2 2 0 0 0 2.8 2.8 M9.9 5.8A9.8 9.8 0 0 1 12 5.5c6.2 0 9.8 6.5 9.8 6.5a16.8 16.8 0 0 1-3.3 4.2 M6.3 6.3C3.9 8 2.2 12 2.2 12s3.6 6.5 9.8 6.5a9.9 9.9 0 0 0 4.6-1.1',
    calculator:'M6 2.5h12A1.5 1.5 0 0 1 19.5 4v16a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 20V4A1.5 1.5 0 0 1 6 2.5z M7.5 5.5h9v3.5h-9z M8 13h.5m3.25 0h.5m3.25 0h.5 M8 16.8h.5m3.25 0h.5m3.25 0h.5',
    pdf:'M6 2.5h8.5L19.5 7.5V20a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 20V4A1.5 1.5 0 0 1 6 2.5z M14 2.5V8h5.5 M8 13h5 M8 16.5h8',
    tools:'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94z',
    copy:'M9 9a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2z M5 15H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v1',
    text:'M4 6V4h16v2 M12 4v16 M8.5 20h7',
    save:'M5 3h11l4 4v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M7.5 3v5.5h8V3 M7.5 21v-7h9v7',
    board:'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M8 7.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z M16 13.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z M9.5 9h3l2.5 2.5v2 M7.5 16h3.5l2-2',
    unfitted:'M8 6h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z M9.5 3v3m5-3v3 M9.5 18v3m5-3v3 M3 9.5h3m-3 5h3 M18 9.5h3m-3 5h3 M4 4l16 16',
    parts:'M8 6h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z M9 3v3m3-3v3m3-3v3 M9 18v3m3-3v3m3-3v3 M3 9h3m-3 3h3m-3 3h3 M18 9h3m-3 3h3m-3 3h3 M9.5 9.5h.01',
    maximize:'M8 3H5a2 2 0 0 0-2 2v3 M16 3h3a2 2 0 0 1 2 2v3 M3 16v3a2 2 0 0 0 2 2h3 M21 16v3a2 2 0 0 1-2 2h-3',
    restore:'M4 9h5V4 M15 4v5h5 M9 20v-5H4 M20 15h-5v5',
    sheets:'M8 3h11a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M4 7v11a2 2 0 0 0 2 2h11 M10 8h7 M10 12h5',
    'sheet-map':'M9 3h6v5H9z M3 16h6v5H3z M15 16h6v5h-6z M12 8v4 M6 16v-4h12v4',
    'all-sheets':'M4 4h6a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z M14 4h6a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z M4 13h6a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1z M14 13h6a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1z',
    fit:'M4 8V5a1 1 0 0 1 1-1h3 M16 4h3a1 1 0 0 1 1 1v3 M4 16v3a1 1 0 0 0 1 1h3 M20 16v3a1 1 0 0 1-1 1h-3 M9 9h6v6H9z',
    page:'M14 2.5H6A1.5 1.5 0 0 0 4.5 4v16A1.5 1.5 0 0 0 6 21.5h12a1.5 1.5 0 0 0 1.5-1.5V8z M14 2.5V8h5.5 M8 12.5h8 M8 16.5h5',
    undo:'M8.5 5.5 4 10l4.5 4.5 M4 10h10.5a5.5 5.5 0 0 1 5.5 5.5V19',
    redo:'m15.5 5.5 4.5 4.5-4.5 4.5 M20 10H9.5A5.5 5.5 0 0 0 4 15.5V19',
    magnet:'M6 4v7a6 6 0 0 0 12 0V4h-3.5v7a2.5 2.5 0 0 1-5 0V4z M6 7.5h3.5 M14.5 7.5H18',
    plus:'M5 12h14 M12 5v14',
    minus:'M5 12h14',
    inspect:'M11 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4.5 M16 4a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z M18.6 10.1 21 12.5 M8 12.5h4 M8 16h7',
    explorer:'M5 4v12a2 2 0 0 0 2 2h3 M5 10h5 M10 4h9a1 1 0 0 1 1 1v2.5a1 1 0 0 1-1 1h-9z M10 10.5h9a1 1 0 0 1 1 1V14a1 1 0 0 1-1 1h-9z M10 17h9a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1h-9z',
    variables:'M7 3.5H5.5a2 2 0 0 0-2 2v4l-1.5 2.5 1.5 2.5v4a2 2 0 0 0 2 2H7 M17 3.5h1.5a2 2 0 0 1 2 2v4L22 12l-1.5 2.5v4a2 2 0 0 1-2 2H17 M9.5 9l5 6m0-6-5 6',
    probe:'M4 6a2 2 0 0 1 2-2h5a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z M11 14a2 2 0 0 1 2-2h5a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2z M13 8h3.5a1.5 1.5 0 0 1 1.5 1.5V12 M6 12v3.5A1.5 1.5 0 0 0 7.5 17H11',
    detach:'M11 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-6 M15 3h6v6 M21 3l-9.5 9.5',
    dock:'M4 4h16a1.5 1.5 0 0 1 1.5 1.5v13A1.5 1.5 0 0 1 20 20H4a1.5 1.5 0 0 1-1.5-1.5v-13A1.5 1.5 0 0 1 4 4z M15 4v16 M6.5 12h5m-2.2-2.5L11.8 12l-2.5 2.5',
    testpoints:'M4 18h16 M7.5 18v-7.5 M16.5 18v-7.5 M7.5 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z M16.5 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z M12 18v3.5',
    comment:'M21 14.5a2 2 0 0 1-2 2H8l-4.5 3.8V5.5a2 2 0 0 1 2-2H19a2 2 0 0 1 2 2z M8 8.5h8 M8 12h5',
    'comment-pin':'M12 2.5a6.8 6.8 0 0 0-6.8 6.8c0 4.9 6.8 12.2 6.8 12.2s6.8-7.3 6.8-12.2A6.8 6.8 0 0 0 12 2.5z M12 6.8a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8z',
    'comment-add':'M21 14.5a2 2 0 0 1-2 2H8l-4.5 3.8V5.5a2 2 0 0 1 2-2H19a2 2 0 0 1 2 2z M12 7v6 M9 10h6',
    ruler:'M21.3 8.7 8.7 21.3a1 1 0 0 1-1.4 0l-4.6-4.6a1 1 0 0 1 0-1.4L15.3 2.7a1 1 0 0 1 1.4 0l4.6 4.6a1 1 0 0 1 0 1.4z M14.5 5.5l2 2 M11.5 8.5l2.5 2.5 M8.5 11.5l2 2 M5.5 14.5l2.5 2.5',
    grid:'M5 3.5h14A1.5 1.5 0 0 1 20.5 5v14a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5z M3.5 9.2h17 M3.5 14.8h17 M9.2 3.5v17 M14.8 3.5v17',
    flip:'M12 3v18 M4 7.5 9 12l-5 4.5z M20 7.5 15 12l5 4.5z',
    cube:'M12 2.5 20.5 7.2v9.6L12 21.5 3.5 16.8V7.2z M3.5 7.2 12 12l8.5-4.8 M12 12v9.5',
    theme:'M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7z',
    settings:'M4 6h4m4 0h8 M10 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4z M4 12h10m4 0h2 M16 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z M4 18h2m4 0h10 M8 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
    area:'M4 8V5a1 1 0 0 1 1-1h3 M16 4h3a1 1 0 0 1 1 1v3 M4 16v3a1 1 0 0 0 1 1h3 M20 16v3a1 1 0 0 1-1 1h-3 M12 9v6 M9 12h6',
    camera:'M21 19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8.5a2 2 0 0 1 2-2h2.5l1.8-2.5h5.4l1.8 2.5H19a2 2 0 0 1 2 2z M12 9.5a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6z',
    assembly:'M4 7.5h16A1.5 1.5 0 0 1 21.5 9v10a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 19V9A1.5 1.5 0 0 1 4 7.5z M8.5 7.5V5a1.5 1.5 0 0 1 1.5-1.5h4A1.5 1.5 0 0 1 15.5 5v2.5 M8 12v4.5 M12 12v4.5 M16 12v4.5',
    import:'M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4 M12 3v12 M8 11l4 4 4-4',
    trash:'M4 6h16 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7m4-7v7',
    close:'M6.5 6.5l11 11 M17.5 6.5l-11 11',
    net:'M6 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z M18 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z M18 15a2 2 0 1 0 0 4 2 2 0 0 0 0-4z M8 8h8 M11 8l4 9h1',
    'multi-highlight':'M12 8H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-7 M8 8V5a1 1 0 0 1 1-1h4 M16 16h3a1 1 0 0 0 1-1v-4 M18 3v6 M15 6h6',
    ratsnest:'M5.5 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z M18.5 5a2 2 0 1 0 0 4 2 2 0 0 0 0-4z M12 15.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4z M7.4 7.6l9.2-.6 M6.8 9.6l4 6 M17.2 8.6l-4 7',
    'net-names':'M3 17.5h5.5l2.5-2.5h9 M5.5 17.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0z M9 4.5h8.5L21 8l-3.5 3.5H9A1.5 1.5 0 0 1 7.5 10V6A1.5 1.5 0 0 1 9 4.5z M11 8h.01',
    'diff-pair':'M6 6a1.6 1.6 0 1 0 0 3.2A1.6 1.6 0 0 0 6 6z M6 14.8a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2z M7.6 7.6h3.2l2.6 2.4H20 M7.6 16.4h3.2l2.6-2.4H20',
    numbers:'M5 4h14a1.5 1.5 0 0 1 1.5 1.5v13A1.5 1.5 0 0 1 19 20H5a1.5 1.5 0 0 1-1.5-1.5v-13A1.5 1.5 0 0 1 5 4z M8 9.5 9.5 8v8 M13.5 9.5a2 2 0 0 1 3.8.7c0 1.6-3.8 3.6-3.8 5.8h4',
    bus:'M3.5 12h17 M7 7l3 5 M13 7l3 5 M8.5 17l3-5 M14.5 17l3-5',
    locate:'M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M12 2v3m0 14v3M2 12h3m14 0h3 M12 10.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6z',
    layers:'M12 3 2.5 8 12 13l9.5-5z M2.5 12.5 12 17.5l9.5-5 M2.5 17 12 22l9.5-5',
    search:'M10.5 3.5a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M15.6 15.6 20.5 20.5',
    sheet:'M5.5 3h13A1.5 1.5 0 0 1 20 4.5v15a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19.5v-15A1.5 1.5 0 0 1 5.5 3z M9 8v8l7-4z M6.5 10H9 M6.5 14H9 M16 12h1.8',
    help:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M9.5 9.2a2.6 2.6 0 0 1 5 .8c0 1.8-2.5 2.2-2.5 3.8 M12 17h.01',
    info:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 11v5.5 M12 7.5h.01',
    pin:'M12 16v5 M9 3.5h6l1 6.5 2 2v2H6v-2l2-2z',
    track:'M4 18h5l6-12h5 M4 16.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z M20 4.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z',
    link:'M10 13a4.5 4.5 0 0 0 6.36.36l2.83-2.83a4.5 4.5 0 0 0-6.36-6.36L11.2 5.8 M14 11a4.5 4.5 0 0 0-6.36-.36l-2.83 2.83a4.5 4.5 0 0 0 6.36 6.36l1.6-1.6',
    annotate:'M12 20h9 M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
    'board-side':'M4 7h16 M4 17h16 M8 4l-3 3 3 3 M16 14l3 3-3 3',
    'select-area':'M4 8V5a1 1 0 0 1 1-1h3 M16 4h3a1 1 0 0 1 1 1v3 M4 16v3a1 1 0 0 0 1 1h3 M20 16v3a1 1 0 0 1-1 1h-3 M9 4h6 M9 20h6 M4 10v4 M20 10v4',
    'copy-schematic':'M8 8h11a1.5 1.5 0 0 1 1.5 1.5v10A1.5 1.5 0 0 1 19 21H8a1.5 1.5 0 0 1-1.5-1.5v-10A1.5 1.5 0 0 1 8 8z M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H6.5'
  };
  const brands={"github":{"viewBox":"0 0 98 96","paths":[{"d":"M41.4395 69.3848C28.8066 67.8535 19.9062 58.7617 19.9062 46.9902C19.9062 42.2051 21.6289 37.0371 24.5 33.5918C23.2559 30.4336 23.4473 23.7344 24.8828 20.959C28.7109 20.4805 33.8789 22.4902 36.9414 25.2656C40.5781 24.1172 44.4062 23.543 49.0957 23.543C53.7852 23.543 57.6133 24.1172 61.0586 25.1699C64.0254 22.4902 69.2891 20.4805 73.1172 20.959C74.457 23.543 74.6484 30.2422 73.4043 33.4961C76.4668 37.1328 78.0937 42.0137 78.0937 46.9902C78.0937 58.7617 69.1934 67.6621 56.3691 69.2891C59.623 71.3945 61.8242 75.9883 61.8242 81.252L61.8242 91.2051C61.8242 94.0762 64.2168 95.7031 67.0879 94.5547C84.4102 87.9512 98 70.6289 98 49.1914C98 22.1074 75.9883 6.69539e-07 48.9043 4.309e-07C21.8203 1.92261e-07 -1.9479e-07 22.1074 -4.3343e-07 49.1914C-6.20631e-07 70.4375 13.4941 88.0469 31.6777 94.6504C34.2617 95.6074 36.75 93.8848 36.75 91.3008L36.75 83.6445C35.4102 84.2188 33.6875 84.6016 32.1562 84.6016C25.8398 84.6016 22.1074 81.1563 19.4277 74.7441C18.375 72.1602 17.2266 70.6289 15.0254 70.3418C13.877 70.2461 13.4941 69.7676 13.4941 69.1934C13.4941 68.0449 15.4082 67.1836 17.3223 67.1836C20.0977 67.1836 22.4902 68.9063 24.9785 72.4473C26.8926 75.2227 28.9023 76.4668 31.2949 76.4668C33.6875 76.4668 35.2187 75.6055 37.4199 73.4043C39.0469 71.7773 40.291 70.3418 41.4395 69.3848Z","fill":"currentColor"}]},"gitlab":{"viewBox":"110 110 160 160","paths":[{"d":"M265.26416,174.37243l-.2134-.55822-21.19899-55.30908c-.4236-1.08359-1.18542-1.99642-2.17699-2.62689-.98837-.63373-2.14749-.93253-3.32305-.87014-1.1689.06239-2.29195.48925-3.20809,1.21821-.90957.73554-1.56629,1.73047-1.87493,2.85346l-14.31327,43.80662h-57.90965l-14.31327-43.80662c-.30864-1.12299-.96536-2.11791-1.87493-2.85346-.91614-.72895-2.03911-1.15582-3.20809-1.21821-1.17548-.06239-2.33468.23641-3.32297.87014-.99166.63047-1.75348,1.5433-2.17707,2.62689l-21.19891,55.31237-.21348.55493c-6.28158,16.38521-.92929,34.90803,13.05891,45.48782.02621.01641.04922.03611.07552.05582l.18719.14119,32.29094,24.17392,15.97151,12.09024,9.71951,7.34871c2.34117,1.77316,5.57877,1.77316,7.92002,0l9.71943-7.34871,15.96822-12.09024,32.48142-24.31511c.02958-.02299.05588-.04269.08538-.06568,13.97834-10.57977,19.32735-29.09604,13.04905-45.47796Z","fill":"currentColor"}]}};
  function icon(name){if(brands[name]){const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");svg.setAttribute("viewBox",brands[name].viewBox);svg.setAttribute("class","ui-icon ui-brand ui-brand-"+name);svg.setAttribute("aria-hidden","true");svg.setAttribute("focusable","false");for(const entry of brands[name].paths){const path=document.createElementNS(svg.namespaceURI,"path");path.setAttribute("d",entry.d);path.setAttribute("fill","currentColor");svg.append(path);}return svg;}const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class','ui-icon');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',paths[name]||paths.parts);path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width',name==='more'?'5.5':'1.75');path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');svg.append(path);return svg;}
  // Stable toolbar roles override old generic glyphs without coupling viewers
  // to each other's control construction or changing their event handlers.
  const semanticIds={partsButton:'explorer',dockNavigator:'explorer',schematicVariablesButton:'variables',mainLayerBrowser:'layers',netQuickViews:'probe',openTestpoints:'testpoints',openEngineeringTools:'tools',commentBack:'back',commentForward:'forward',commentHome:'home',toggleCommentMarkers:'comment-pin',terminalNumbersButton:'numbers',topNetNamesButton:'net-names',highlightDifferentialPair:'diff-pair',allSheetPagesButton:'all-sheets',ratsnestToggle:'ratsnest'};
  function decorateClose(button){
    if(button.tagName!=='BUTTON')return false;
    const label=button.getAttribute('aria-label')||button.getAttribute('title')||'';
    const text=button.textContent.trim();
    const closesSurface=/^close(?:$|\s)/i.test(label)&&!/^close\s+(?:(?:this|the)\s+)?(?:issue|discussion|thread)\b/i.test(label);
    if(!(closesSurface||button.classList.contains('surface-dismiss')||(!label&&/^(?:Close|[×✕✖])$/.test(text))))return false;
    if(button.dataset.uiCloseControl==='true')return true;
    const cross=icon('close');
    cross.setAttribute('width','17');cross.setAttribute('height','17');
    cross.firstElementChild.setAttribute('stroke','#d36e84');
    if(!button.hasAttribute('aria-label'))button.setAttribute('aria-label',label||'Close');
    if(!button.hasAttribute('title'))button.setAttribute('title',label||'Close');
    button.classList.add('ui-close-control');
    button.dataset.uiCloseControl='true';
    button.replaceChildren(cross);
    return true;
  }
  function decorate(scope=document){const nodes=[...(scope.matches?.('[data-icon]')?[scope]:[]),...scope.querySelectorAll('[data-icon]')];for(const node of nodes){if(decorateClose(node))continue;const name=semanticIds[node.id]||node.dataset.icon;node.dataset.icon=name;const existing=node.querySelector('svg');if(existing){if(node.dataset.uiIcon&&node.dataset.uiIcon!==name){existing.replaceWith(icon(name));node.dataset.uiIcon=name;}continue;}if(node.tagName==='BUTTON'){const label=document.createElement('span');label.className='button-label';label.textContent=node.textContent;if(!node.hasAttribute('aria-label'))node.setAttribute('aria-label',label.textContent.trim());node.replaceChildren(icon(name),label);}else node.prepend(icon(name));node.dataset.uiIcon=name;}}
  function label(node,text){const span=node.querySelector('.button-label');if(span)span.textContent=text;else node.textContent=text;}
  root.KiCadUIIcons={icon,decorate,decorateClose,label};
  // Only decorate simple action labels. Never replace inputs, connection badges,
  // rich file rows, or existing icons; original button nodes and handlers survive.
  const actions={
    'Present project':['page','Present project'],'Create slides':['sheet','Create slides'],
    'File features':['info','File features'],'3D':['cube','3D'],'Ratsnest':['ratsnest','Ratsnest'],
    'Highlight DP':['diff-pair','Highlight DP'],
    'Project':['folder','Project'],'Schematic':['sheet','Schematic'],'Layout':['board','Layout'],
    'Overview':['inspect','Overview'],'All settings':['settings','Settings'],'Constraints & rules':['rules','Rules'],
    'Stackup':['layers','Stackup'],'Gerbers & drills':['layers','Fabrication'],'Saved source':['page','Source'],
    'Open drawing':['board','Open'],'View board setup':['settings','Board setup'],'Refresh structure':['refresh','Refresh'],
    'Light / dark':['theme','Theme'],'Hide project files':['folder','Files'],'Show project files':['folder','Files'],
    'Menu':['menu','Menu'],'Views':['compare','Views'],'Close':['close','Close'],
    'Open a project folder':['folder','Open folder'],'Open a file':['page','Open file'],
    'Open files':['page','Files'],'Open folder':['folder','Folder'],'Drive / cloud file':['cloud','Drive / cloud'],
    'GitHub projects':['github','GitHub'],'GitLab projects':['gitlab','GitLab'],
    'Sign in with GitHub':['github','Sign in'],'Sign in with GitLab':['gitlab','Sign in'],
    'Sign out':['account','Sign out'],'Connect GitLab':['gitlab','Connect'],
    'My projects':['folder','My projects'],'My repositories':['folder','Repositories'],
    'Add and open project':['plus','Add project'],'Cancel sign-in':['close','Cancel'],
    'Load more repositories':['plus','More'],'More projects':['plus','More'],
    'Export comments':['import','Export'],'Import comments':['folder','Import'],
    'Capture area':['camera','Capture'],'Remove image':['close','Remove image'],
    'Issue':['rules','Issue'],'Discussion':['comment','Discussion'],
    'Settings, constraints and stackup':['settings','Project settings'],'Download an offline copy':['import','Download'],'Bookmark project':['bookmark','Bookmark'],'Save offline in app':['import','Save offline'],'Your projects':['folder','Library'],'Export project ZIP':['import','Export ZIP'],
    'Download project to device':['import','Download project'],'Open from Drive or cloud storage':['cloud','Drive / cloud'],
    'Sheets and parts':['explorer','Explorer'],'Explorer':['explorer','Explorer'],'Properties':['inspect','Properties'],'Inspect':['inspect','Inspect'],'Variables':['variables','Variables'],'Clear highlights':['close','Clear'],
    'Layers':['layers','Layers'],'Probe layers':['layers','Layers'],'Probe views':['probe','Probe views'],'Open probe':['probe','Open probe'],
    'Float':['detach','Float'],'Dock':['dock','Dock'],'Detach':['detach','Detach'],
    'Keep editing':['comment','Keep editing'],'Save draft':['page','Save draft'],'Discard draft':['close','Discard'],
    'Add comment':['plus','Add'],'View comments':['comment','Threads'],'New comment':['plus','New comment'],
    'Publish to GitHub':['send','Publish'],'Publish to GitLab':['send','Publish'],'Download screenshot':['import','Screenshot'],
    'Split schematic + PCB':['flip','Split view'],'Compare commits':['compare','Compare'],
    'Browse designs':['folder','Browse'],'Open review':['comment','Review'],
    'Engineering tools':['tools','Tools'],'Engineering calculators':['calculator','Calculators'],'Calculate':['calculator','Calculate'],
    'PDF viewer':['pdf','PDF viewer'],'Project PDFs':['pdf','Project PDFs'],'Close document':['close','Close document'],
    'Gerber viewer & analyzer':['layers','Gerber analyzer'],'Open Gerber analyzer':['layers','Gerber analyzer'],
    'Import fabrication files':['import','Import files'],'Run analysis':['analytics','Run analysis'],
    'Import BoM / iBOM':['assembly','Import BoM / iBOM'],'BoM manager':['assembly','BoM manager'],
    'Manage':['settings','Manage'],'Manage group':['settings','Manage group'],'Advance assembly':['assembly','Advance assembly'],
    'Next unfinished part':['forward','Next unfinished part'],'Export visible CSV':['import','Export visible CSV'],
    'Export metadata JSON':['import','Export metadata JSON'],'Reset filters':['refresh','Reset filters'],
    'Save management draft':['save','Save management draft'],'Edit KiCad fields':['settings','Edit KiCad fields'],
    'Testpoints & nets':['testpoints','Testpoints & nets'],'Board analytics':['analytics','Board analytics'],
    'Open selected results report':['analytics','Results report'],'Export CSV':['import','Export CSV'],'Export JSON':['import','Export JSON'],
    'Fit drawing':['fit','Fit drawing'],'Measure':['ruler','Measure'],'New measurement':['ruler','New measurement'],
    'ERC':['erc','ERC'],'DRC':['drc','DRC'],'ERC / DRC':['rules','ERC / DRC'],
    'Show all':['eye','Show all'],'Hide all':['eye-off','Hide all'],'Restore view':['refresh','Restore view'],
    'Previous connection':['back','Previous connection'],'Next connection':['forward','Next connection'],
    'Previous item':['back','Previous item'],'Next item':['forward','Next item'],'Clear reports':['close','Clear reports'],
    'Library':['folder','Library'],'This project':['folder','This project'],'Temporary download':['import','Temporary download'],
    'All sheets':['all-sheets','All sheets'],'Select text mode':['text','Select text'],'Copy drawing text':['copy','Copy text'],
    'Select all':['text','Select all'],'Save comment':['save','Save comment'],'Cancel':['close','Cancel'],
    'Next unread':['forward','Next unread'],'Post to GitHub':['send','Post to GitHub'],'Post to GitLab':['send','Post to GitLab'],
    'Privacy policy':['info','Privacy policy']
  };
  function actionIcons(scope){
    const links=scope.matches?.('a')?[scope]:[...scope.querySelectorAll('#sourceLink,#githubLink,#installLink')];
    for(const link of links){if(!['sourceLink','githubLink','installLink'].includes(link.id)||link.querySelector('svg'))continue;const name=/gitlab/i.test(link.textContent)?'gitlab':'github';link.prepend(icon(name));link.classList.add('provider-link');}

    const nodes=scope.matches?.('button')?[scope,...scope.querySelectorAll('button')]:[...scope.querySelectorAll('button')];
    for(const node of nodes){if(decorateClose(node))continue;if(semanticIds[node.id]){node.dataset.icon=semanticIds[node.id];decorate(node);continue;}if(node.childElementCount)continue;const full=node.textContent.trim(),entry=actions[full];if(!entry)continue;
      const provider=(node.id.startsWith('github')||node.id==='connectGitHub')?'github':(node.id.startsWith('gitlab')||node.id==='connectGitLab')?'gitlab':entry[0];node.dataset.icon=provider;node.classList.add('icon-caption');node.title=node.title||full;
      node.setAttribute('aria-label',node.getAttribute('aria-label')||full);node.replaceChildren(icon(provider),Object.assign(document.createElement('span'),{className:'button-label',textContent:entry[1]}));node.dataset.uiIcon=provider;
    }
  }
  function start(){
    const csp=document.querySelector?.('meta[http-equiv="Content-Security-Policy"]')?.getAttribute?.('content')||'';
    if(!csp.includes("style-src 'self'")){const style=document.createElement('style');style.textContent=':where(.ui-icon){display:block;width:17px;height:17px;flex:0 0 17px;vertical-align:middle}.icon-caption{display:inline-flex;align-items:center;justify-content:center;gap:6px}.icon-caption .button-label{font-size:inherit;line-height:1.3}.ui-brand-github{color:#fff;color:light-dark(#000,#fff)}body[data-ui-theme=light] .ui-brand-github{color:#000}.project-tabs .icon-caption{flex-direction:column;gap:4px;min-height:48px;padding:6px 12px}.project-tabs .button-label{font-size:12px}.provider-link{display:inline-flex;align-items:center;gap:8px;font-size:12px}';document.head.append(style);}
    for(const [id,name] of [['githubButton','github'],['gitlabButton','gitlab']]){const b=document.getElementById(id);if(b&&!b.querySelector('svg')){b.prepend(icon(name));b.classList.add('icon-caption');}}
    actionIcons(document);new MutationObserver(records=>{for(const record of records){if(record.target.nodeType===1&&['BUTTON','A'].includes(record.target.tagName))actionIcons(record.target);for(const node of record.addedNodes)if(node.nodeType===1)actionIcons(node);}}).observe(document.body,{childList:true,subtree:true});
  }
  if(typeof document!=='undefined'){if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();}
  if(typeof module==='object'&&module.exports)module.exports={paths};
})(globalThis);
