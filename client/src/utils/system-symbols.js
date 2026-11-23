/* ClassIntra 原创自绘系统控件，不包含 Apple 图形或字体数据。 */
/* 所有路径统一使用 24px 画布、1.75px 笔画、圆端点与圆连接。 */
var VIEW_BOX = '0 0 24 24';
var STROKE_WIDTH = 1.75;
var STYLE_ID = 'classintra-system-symbols';

// 只使用受信任的固定几何；名称仅用于查表，不拼入标记或外部地址。
var SYMBOL_PATHS = {
  'back': ['M19.5 12H4.5M11.5 5l-7 7 7 7'],
  'close': ['M6 6l12 12M18 6L6 18'],
  'plus': ['M12 4.5v15M4.5 12h15'],
  'minus': ['M4.5 12h15'],
  'search': ['M17.5 10.5a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z', 'M15.5 15.5l5 5'],
  'gear': [
    'M10 3h4l.5 2.5 1.5.9 2.5-.75 2 3.5-1.85 1.75v2.2l1.85 1.75-2 3.5-2.5-.75-1.5.9L14 21h-4l-.5-2.5-1.5-.9-2.5.75-2-3.5 1.85-1.75v-2.2L3.5 9.15l2-3.5L8 6.4l1.5-.9Z',
    'M15.25 12a3.25 3.25 0 1 1-6.5 0 3.25 3.25 0 0 1 6.5 0Z'
  ],
  'info': ['M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z', 'M12 10.75v6M12 7.2v.15'],
  'check': ['M5.5 12.5l4.5 4.5 8.5-10'],
  'chevron-right': ['M9 5.5l6.5 6.5L9 18.5'],
  'chevron-left': ['M15 5.5 8.5 12l6.5 6.5'],
  'chevron-up': ['M5.5 15 12 8.5l6.5 6.5'],
  'chevron-down': ['M5.5 9 12 15.5 18.5 9'],
  'person': ['M15.5 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Z', 'M5 20v-1.5a7 6 0 0 1 14 0V20'],
  'people': [
    'M12.5 7.25a3.25 3.25 0 1 1-6.5 0 3.25 3.25 0 0 1 6.5 0Z',
    'M2.5 20v-1.25a6.75 5.75 0 0 1 13.5 0V20',
    'M16.25 4.5a3 3 0 0 1 0 6M17.75 14a5 5 0 0 1 3.75 4.75V20'
  ],
  'bell': ['M5.25 17h13.5L17 14.5V9a5 5 0 0 0-10 0v5.5L5.25 17ZM10 20h4M12 2.5V4'],
  'lock': ['M8 10V7a4 4 0 0 1 8 0v3', 'M6.5 10h11a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.5v-8A1.5 1.5 0 0 1 6.5 10Z', 'M12 14v3'],
  'pin': ['M8 3h8M9.5 3v6L6.5 12v2h11v-2l-3-3V3M12 14v7'],
  'photo': [
    'M5 4.5h14A1.5 1.5 0 0 1 20.5 6v12a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18V6A1.5 1.5 0 0 1 5 4.5Z',
    'M3.5 16l5-5 6 6 3-3 3 3M16.5 8.5v.15'
  ],
  'cloud': ['M6.5 18.5h11a4 4 0 0 0 .55-7.95 6.25 6.25 0 0 0-12-1.55 4.75 4.75 0 0 0 .45 9.5Z'],
  'folder': ['M3 7V5.5A1.5 1.5 0 0 1 4.5 4h5l2 3h8A1.5 1.5 0 0 1 21 8.5v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5V7Z'],
  'document': ['M6.5 3H14l4.5 4.5v12A1.5 1.5 0 0 1 17 21H6.5A1.5 1.5 0 0 1 5 19.5v-15A1.5 1.5 0 0 1 6.5 3ZM14 3v5h4.5M8.5 12h7M8.5 16h7'],
  'trash': ['M4 6.5h16M9 6.5V3.5h6v3M6 6.5l.75 13A1.5 1.5 0 0 0 8.25 21h7.5a1.5 1.5 0 0 0 1.5-1.5l.75-13M10 10v7M14 10v7'],
  'clock': ['M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z', 'M12 6.5V12l3.75 2.25'],
  'calendar': [
    'M5 5h14a1.5 1.5 0 0 1 1.5 1.5v13A1.5 1.5 0 0 1 19 21H5a1.5 1.5 0 0 1-1.5-1.5v-13A1.5 1.5 0 0 1 5 5ZM3.5 9.5h17M8 3v4M16 3v4',
    'M8 13.5h.15M12 13.5h.15M16 13.5h.15M8 17h.15M12 17h.15'
  ],
  'arrow-up-right': ['M5.5 18.5l13-13M7 5.5h11.5V17'],
  'sign-out': ['M10 4H5a1.5 1.5 0 0 0-1.5 1.5v13A1.5 1.5 0 0 0 5 20h5M9 12h12M16 7l5 5-5 5'],
  'refresh': ['M20 10a8.25 8.25 0 0 0-14-4L3.5 8.5M3.5 3.5v5h5M4 14a8.25 8.25 0 0 0 14 4l2.5-2.5M15.5 15.5h5v5'],
  'download': ['M12 3.5v11M7.5 10l4.5 4.5 4.5-4.5M4 15.5v3.75A1.75 1.75 0 0 0 5.75 21h12.5A1.75 1.75 0 0 0 20 19.25V15.5'],
  'upload': ['M12 15V4M7.5 8.5 12 4l4.5 4.5M4 15.5v3.75A1.75 1.75 0 0 0 5.75 21h12.5A1.75 1.75 0 0 0 20 19.25V15.5'],
  'link': ['M9.25 14.75l5.5-5.5M8 10l-3.25 3.25a4.25 4.25 0 0 0 6 6L14 16M10 8l3.25-3.25a4.25 4.25 0 0 1 6 6L16 14'],
  'copy': ['M8 7.5V4.75A1.75 1.75 0 0 1 9.75 3h9A1.75 1.75 0 0 1 20.5 4.75v9a1.75 1.75 0 0 1-1.75 1.75H16', 'M5.25 8.5h9A1.75 1.75 0 0 1 16 10.25v9A1.75 1.75 0 0 1 14.25 21h-9a1.75 1.75 0 0 1-1.75-1.75v-9A1.75 1.75 0 0 1 5.25 8.5Z'],
  'more': ['M5.6 12a.6.6 0 1 1-1.2 0 .6.6 0 0 1 1.2 0ZM12.6 12a.6.6 0 1 1-1.2 0 .6.6 0 0 1 1.2 0ZM19.6 12a.6.6 0 1 1-1.2 0 .6.6 0 0 1 1.2 0Z'],
  'sliders': ['M6 3v5M6 12v9M12 3v10M12 17v4M18 3v3M18 10v11M3.5 8h5v4h-5ZM9.5 13h5v4h-5ZM15.5 6h5v4h-5Z'],
  'heart': ['M12 20.5 4.5 13a5 5 0 0 1 7.5-6.5A5 5 0 0 1 19.5 13Z'],
  'play': ['M7 4.5 20 12 7 19.5Z'],
  'pause': ['M6.5 4.5h3v15h-3ZM14.5 4.5h3v15h-3Z'],
  'share': ['M12 14V3M7.75 7.25 12 3l4.25 4.25M7.5 9H5.75A1.75 1.75 0 0 0 4 10.75v8.5A1.75 1.75 0 0 0 5.75 21h12.5A1.75 1.75 0 0 0 20 19.25v-8.5A1.75 1.75 0 0 0 18.25 9H16.5'],
  'bookmark': ['M6 21V4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5V21l-6-4Z'],
  'shield': ['M12 3 20 6v6c0 4.5-4 7.5-8 9-4-1.5-8-4.5-8-9V6Z'],
  'grid': [
    'M4.5 3.5h4A1 1 0 0 1 9.5 4.5v4a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1Z',
    'M15.5 3.5h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1Z',
    'M4.5 14.5h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1Z',
    'M15.5 14.5h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1Z'
  ],
  'list': ['M8 5.5h12M8 12h12M8 18.5h12M3.5 5.5h.15M3.5 12h.15M3.5 18.5h.15'],
  'calculator': ['M6.5 2.75h11A1.75 1.75 0 0 1 19.25 4.5v15A1.75 1.75 0 0 1 17.5 21.25h-11A1.75 1.75 0 0 1 4.75 19.5v-15A1.75 1.75 0 0 1 6.5 2.75Z', 'M8 6.5h8v3H8ZM8 13h.15M12 13h.15M16 13h.15M8 17h.15M12 17h.15M16 17h.15'],
  'sun': ['M16.25 12a4.25 4.25 0 1 1-8.5 0 4.25 4.25 0 0 1 8.5 0Z', 'M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.25 5.25l1.5 1.5M17.25 17.25l1.5 1.5M5.25 18.75l1.5-1.5M17.25 6.75l1.5-1.5'],
  'moon': ['M20 14.75A8.5 8.5 0 1 1 9.25 4 7 7 0 0 0 20 14.75Z'],
  'arrow-right': ['M4.5 12h15M12.5 5l7 7-7 7'],
  'arrow-up': ['M12 19.5v-15M5 11.5l7-7 7 7'],
  'arrow-down': ['M12 4.5v15M5 12.5l7 7 7-7'],
  'external-link': ['M13.5 3.5h7v7M11 13l9.5-9.5M9 4.5H5.25A1.75 1.75 0 0 0 3.5 6.25v12.5a1.75 1.75 0 0 0 1.75 1.75h12.5a1.75 1.75 0 0 0 1.75-1.75V15'],
  'folder-open': ['M3 11V5.5A1.5 1.5 0 0 1 4.5 4h5l2 3h7A1.5 1.5 0 0 1 20 8.5V10', 'M3 10.5h18.5l-3 9.5h-16Z'],
  'more-vertical': ['M12 5.6a.6.6 0 1 1 0-1.2 .6.6 0 0 1 0 1.2ZM12 12.6a.6.6 0 1 1 0-1.2 .6.6 0 0 1 0 1.2ZM12 19.6a.6.6 0 1 1 0-1.2 .6.6 0 0 1 0 1.2Z'],
  'menu': ['M4 5.5h16M4 12h16M4 18.5h16'],
  'home': ['M2.75 10.5 12 3l9.25 7.5M5 9v11h4.5v-6h5v6H19V9'],
  'edit': ['M14.5 5.5l4 4M4 20l1-5L16.5 3.5a1.75 1.75 0 0 1 2.5 0l1.5 1.5a1.75 1.75 0 0 1 0 2.5L9 19Z'],
  'eye': ['M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z', 'M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z'],
  'mail': ['M4.5 5h15A1.5 1.5 0 0 1 21 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-11A1.5 1.5 0 0 1 4.5 5ZM3.5 6.5 12 13l8.5-6.5'],
  'message': ['M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 3v-3.25A2 2 0 0 1 3 16V6a2 2 0 0 1 2-2Z', 'M7.5 9h9M7.5 13h6'],
  'send': ['M21 3 3 10.5l7.5 3L13.5 21 21 3ZM10.5 13.5 21 3'],
  'warning': ['M12 3 22 20.5H2ZM12 9v5.5M12 17.5v.15'],
  'help': ['M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z', 'M9 8.5a3 2.75 0 0 1 6 0c0 2-3 2.25-3 4.5M12 16.5v.15'],
  'sign-in': ['M14 4h5a1.5 1.5 0 0 1 1.5 1.5v13A1.5 1.5 0 0 1 19 20h-5M3 12h12M10 7l5 5-5 5'],
  'music': ['M8 17.5V6l11-2v11.5M8 10l11-2', 'M8 17.5a2.75 2.25 0 1 1-5.5 0 2.75 2.25 0 0 1 5.5 0ZM19 15.5a2.75 2.25 0 1 1-5.5 0 2.75 2.25 0 0 1 5.5 0Z'],
  'star': ['M12 2.75l2.8 5.75 6.35.9-4.6 4.5 1.1 6.35L12 17.25l-5.65 3 1.1-6.35-4.6-4.5 6.35-.9Z'],
  'rotate-left': ['M4.5 15a8 8 0 1 0 0-6', 'M4.5 4.5V9H9'],
  'rotate-right': ['M19.5 15a8 8 0 1 1 0-6', 'M15 9h4.5V4.5'],
  'video': ['M4.5 6.5h9A1.5 1.5 0 0 1 15 8v8a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 3 16V8a1.5 1.5 0 0 1 1.5-1.5ZM15 10l6-3.5v11L15 14'],
  'palette': ['M12 3a9 9 0 1 0 0 18h1a2.5 2.5 0 0 0 2.15-3.75 1.5 1.5 0 0 1 1.3-2.25H18a3 3 0 0 0 3-3 9 9 0 0 0-9-9Z', 'M7 10v.15M10.5 6.75v.15M15.5 7.5v.15M17.5 11.25v.15'],
  'film': ['M4.5 4h15A1.5 1.5 0 0 1 21 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5v-13A1.5 1.5 0 0 1 4.5 4ZM7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4'],
  'utensils': ['M3.5 3v6a3 3 0 0 0 6 0V3M6.5 3v18M20.5 21V3c-4 1.5-5 5-5 9h5'],
  'fire': ['M12 3c1 4-4.5 5.25-4.5 9.5 0 .75.25 1.5.75 2-2-.5-3-2-3-4-1.5 2-2 3.75-2 5.5a8.25 6 0 0 0 16.5 0c0-4.25-2.25-7.5-5.5-10 .5 2.25-.25 4-1.25 5C13.5 8.25 14 5.25 12 3Z'],
  'store': ['M3.5 8 5 3h14l1.5 5ZM3.5 8v1.5a2.125 2.125 0 0 0 4.25 0 2.125 2.125 0 0 0 4.25 0 2.125 2.125 0 0 0 4.25 0 2.125 2.125 0 0 0 4.25 0V8M5 11v10h14V11M9.5 21v-6h5v6'],
  'clock-rotate-left': ['M3.5 9a8.5 8.5 0 1 1-.25 5M3.5 4v5h5', 'M12 7v5l3.5 2'],
  'cloud-arrow-up': ['M7.5 18H6.25a4.25 4.25 0 0 1-.5-8.5A6.25 6.25 0 0 1 17.75 8a5 5 0 0 1 .5 10H16.5', 'M12 21V11M7.75 15.25 12 11l4.25 4.25'],
  'microphone': ['M15 6v6a3 3 0 0 1-6 0V6a3 3 0 0 1 6 0Z', 'M5.5 11.5V12a6.5 6.5 0 0 0 13 0v-.5M12 18.5V22M8.5 22h7'],
  'gift': ['M4.5 11.5V21h15v-9.5M3 7.5h18v4H3ZM12 7.5V21', 'M12 7.5C7 7.5 4.5 6 5.5 3.75 7 1 10.5 4.5 12 7.5Zm0 0c5 0 7.5-1.5 6.5-3.75C17 1 13.5 4.5 12 7.5Z'],
  'key': ['M10.5 11a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM10.5 11H21v4h-3v-4M15 11v3'],
  'plug': ['M8 3v4M16 3v4M6 7h12v4a6 6 0 0 1-12 0ZM12 17v2a2 2 0 0 0 2 2h2'],
  'chart-line': ['M3.5 3.5v17h17M7 15l4-4 4 2 6-7'],
  'camera': ['M4.5 6.5h3l1.5-3h6l1.5 3h3a1.5 1.5 0 0 1 1.5 1.5v11a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 19V8a1.5 1.5 0 0 1 1.5-1.5Z', 'M16 13.5a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z'],
  'zoom-in': ['M17.5 10.5a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM15.5 15.5l5 5M10.5 7.5v6M7.5 10.5h6'],
  'zoom-out': ['M17.5 10.5a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM15.5 15.5l5 5M7.5 10.5h6'],
  'expand': ['M8.5 3.5h-5v5M3.5 3.5 9 9M15.5 20.5h5v-5M20.5 20.5 15 15'],
  'chart-bar': ['M4 13h4v8H4ZM10 8h4v13h-4ZM16 3h4v18h-4Z'],
  'poll': ['M5 3.5h14A1.5 1.5 0 0 1 20.5 5v14a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5Z', 'M8 13v4M12 7v10M16 10v7'],
  'checklist': ['M8 4.5H5a1.5 1.5 0 0 0-1.5 1.5v13A1.5 1.5 0 0 0 5 20.5h14a1.5 1.5 0 0 0 1.5-1.5V6A1.5 1.5 0 0 0 19 4.5h-3M8 2.5h8v4H8Z', 'M7 10l1 1 2-2M12 10h5M7 15l1 1 2-2M12 15h5'],
  'right-left': ['M3 7.5h18M16.5 3l4.5 4.5-4.5 4.5M21 16.5H3M7.5 12 3 16.5 7.5 21'],
  'cake-candles': ['M5 10h14a1.5 1.5 0 0 1 1.5 1.5V21h-17v-9.5A1.5 1.5 0 0 1 5 10ZM3.5 14c2 3 3.5-1 5.5 0s3.5 1 5.5 0 4 3 6 0M2.5 21h19', 'M8 10V6M12 10V5M16 10V6M8 3v.5M12 2v.5M16 3v.5'],
  'globe': ['M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z', 'M12 3c5 5 5 13 0 18-5-5-5-13 0-18ZM3 12h18'],
  'envelope-open-text': ['M7 7 3 10v9a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-9l-4-3M3 10l9 6 9-6M3.5 20l6.5-5.5M20.5 20 14 14.5', 'M7 12.5V3h10v9.5M10 6.5h4M10 9.5h4'],
  'user-pen': ['M12.75 7a3.25 3.25 0 1 1-6.5 0 3.25 3.25 0 0 1 6.5 0ZM3 20v-1.25a6.5 5.75 0 0 1 10-4.75', 'M12.5 21l1-4 6-6 2.5 2.5-6 6ZM18 12.5l2.5 2.5'],
  'database': ['M20 6a8 3 0 1 1-16 0 8 3 0 0 1 16 0Z', 'M4 6v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0']
};

// 组合控件与方向简写复用原始路径，继续保持单一图形源。
SYMBOL_PATHS['check-circle'] = [SYMBOL_PATHS.info[0], SYMBOL_PATHS.check[0]];
SYMBOL_PATHS['close-circle'] = [SYMBOL_PATHS.info[0], 'M8.5 8.5l7 7M15.5 8.5l-7 7'];
SYMBOL_PATHS['plus-circle'] = [SYMBOL_PATHS.info[0], 'M12 7.5v9M7.5 12h9'];
SYMBOL_PATHS['circle-exclamation'] = [SYMBOL_PATHS.info[0], 'M12 6.75v7M12 17v.15'];
SYMBOL_PATHS['face-smile'] = [SYMBOL_PATHS.info[0], 'M8.5 9v.15M15.5 9v.15M8 14a4.25 4.25 0 0 0 8 0'];
SYMBOL_PATHS['cloud-arrow-down'] = [SYMBOL_PATHS['cloud-arrow-up'][0], 'M12 11v10M7.75 16.75 12 21l4.25-4.25'];
SYMBOL_PATHS['calendar-day'] = [SYMBOL_PATHS.calendar[0], 'M9.5 13h5v4h-5Z'];
SYMBOL_PATHS.rotate = SYMBOL_PATHS.refresh;
SYMBOL_PATHS.left = SYMBOL_PATHS['chevron-left'];
SYMBOL_PATHS.right = SYMBOL_PATHS['chevron-right'];
SYMBOL_PATHS.up = SYMBOL_PATHS['chevron-up'];
SYMBOL_PATHS.down = SYMBOL_PATHS['chevron-down'];

var DEFINITIONS = Object.create(null);
Object.keys(SYMBOL_PATHS).forEach(function(name) {
  DEFINITIONS[name] = Object.freeze({
    viewBox: VIEW_BOX,
    strokeWidth: STROKE_WIDTH,
    paths: Object.freeze(SYMBOL_PATHS[name])
  });
});
Object.freeze(DEFINITIONS);

/** 返回冻结几何，供 Vue 渲染与 CSS mask 序列化共用。 */
export function systemSymbolDefinition(name) {
  if (typeof name === 'string' && name.length <= 48 && /^[a-z][a-z0-9-]*$/.test(name) && Object.prototype.hasOwnProperty.call(DEFINITIONS, name)) {
    return DEFINITIONS[name];
  }
  return DEFINITIONS.info;
}

/** 返回自包含的白色 alpha SVG；mask 前景色由背景的 currentColor 提供。 */
export function systemSymbolSvg(name) {
  var definition = systemSymbolDefinition(name);
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + definition.viewBox + '" fill="none" stroke="white" stroke-width="' + definition.strokeWidth + '" stroke-linecap="round" stroke-linejoin="round">' + definition.paths.map(function(path) {
    return '<path d="' + path + '"/>';
  }).join('') + '</svg>';
}

// 仅映射明确的控件别名；不使用通配映射，不改写图片、字体或业务内容。
// cloud/sun/moon 同时用于天气内容，另在明确的按钮与导航上下文映射。
var CONTROL_ALIASES = {
  'back': ['fa-arrow-left', 'fa-long-arrow-alt-left'],
  'close': ['fa-xmark', 'fa-times', 'fa-close'],
  'plus': ['fa-plus'],
  'minus': ['fa-minus'],
  'search': ['fa-search', 'fa-magnifying-glass'],
  'gear': ['fa-gear', 'fa-cog'],
  'info': ['fa-circle-info', 'fa-info-circle'],
  'check': ['fa-check'],
  'chevron-right': ['fa-chevron-right', 'fa-angle-right'],
  'chevron-left': ['fa-chevron-left', 'fa-angle-left'],
  'chevron-up': ['fa-chevron-up', 'fa-angle-up'],
  'chevron-down': ['fa-chevron-down', 'fa-angle-down'],
  'person': ['fa-user'],
  'people': ['fa-users', 'fa-user-group', 'fa-people-group'],
  'bell': ['fa-bell'],
  'lock': ['fa-lock', 'fa-lock-keyhole'],
  'pin': ['fa-thumbtack'],
  'photo': ['fa-image'],
  'folder': ['fa-folder'],
  'document': ['fa-file', 'fa-file-lines', 'fa-file-alt'],
  'trash': ['fa-trash', 'fa-trash-can', 'fa-trash-alt'],
  'clock': ['fa-clock'],
  'calendar': ['fa-calendar', 'fa-calendar-days', 'fa-calendar-alt'],
  'arrow-up-right': ['fa-arrow-up-right'],
  'sign-out': ['fa-right-from-bracket', 'fa-sign-out', 'fa-sign-out-alt'],
  'refresh': ['fa-refresh', 'fa-arrows-rotate', 'fa-sync', 'fa-sync-alt'],
  'download': ['fa-download'],
  'upload': ['fa-upload'],
  'link': ['fa-link'],
  'copy': ['fa-copy'],
  'more': ['fa-ellipsis', 'fa-ellipsis-h'],
  'sliders': ['fa-sliders', 'fa-sliders-h'],
  'heart': ['fa-heart'],
  'play': ['fa-play'],
  'pause': ['fa-pause'],
  'share': ['fa-share', 'fa-share-from-square', 'fa-share-square'],
  'bookmark': ['fa-bookmark'],
  'shield': ['fa-shield', 'fa-shield-alt', 'fa-shield-halved'],
  'grid': ['fa-table-cells-large', 'fa-th-large', 'fa-border-all', 'fa-table-cells'],
  'list': ['fa-list', 'fa-list-ul'],
  'calculator': ['fa-calculator'],
  'arrow-right': ['fa-arrow-right', 'fa-arrow-right-long', 'fa-long-arrow-alt-right'],
  'arrow-up': ['fa-arrow-up'],
  'arrow-down': ['fa-arrow-down'],
  'external-link': ['fa-arrow-up-right-from-square', 'fa-external-link', 'fa-external-link-alt'],
  'folder-open': ['fa-folder-open'],
  'more-vertical': ['fa-ellipsis-vertical', 'fa-ellipsis-v'],
  'menu': ['fa-bars'],
  'home': ['fa-house', 'fa-home'],
  'edit': ['fa-pen', 'fa-pencil', 'fa-edit', 'fa-pen-to-square'],
  'eye': ['fa-eye'],
  'mail': ['fa-envelope'],
  'message': ['fa-message', 'fa-comment', 'fa-comment-dots', 'fa-comments'],
  'send': ['fa-paper-plane'],
  'warning': ['fa-triangle-exclamation', 'fa-exclamation-triangle'],
  'help': ['fa-circle-question', 'fa-question-circle'],
  'sign-in': ['fa-right-to-bracket', 'fa-sign-in', 'fa-sign-in-alt'],
  'check-circle': ['fa-circle-check', 'fa-check-circle'],
  'close-circle': ['fa-circle-xmark', 'fa-times-circle'],
  'plus-circle': ['fa-circle-plus', 'fa-plus-circle'],
  'music': ['fa-music'],
  'star': ['fa-star'],
  'rotate-left': ['fa-rotate-left', 'fa-arrow-rotate-left', 'fa-undo', 'fa-undo-alt'],
  'rotate-right': ['fa-rotate-right', 'fa-arrow-rotate-right', 'fa-redo', 'fa-redo-alt'],
  'rotate': ['fa-rotate'],
  'video': ['fa-video'],
  'palette': ['fa-palette'],
  'film': ['fa-film'],
  'utensils': ['fa-utensils'],
  'fire': ['fa-fire'],
  'store': ['fa-store'],
  'clock-rotate-left': ['fa-clock-rotate-left', 'fa-history'],
  'cloud-arrow-up': ['fa-cloud-arrow-up', 'fa-cloud-upload', 'fa-cloud-upload-alt'],
  'cloud-arrow-down': ['fa-cloud-arrow-down', 'fa-cloud-download', 'fa-cloud-download-alt'],
  'calendar-day': ['fa-calendar-day'],
  'microphone': ['fa-microphone'],
  'gift': ['fa-gift'],
  'key': ['fa-key'],
  'face-smile': ['fa-face-smile', 'fa-smile'],
  'plug': ['fa-plug'],
  'chart-line': ['fa-chart-line'],
  'camera': ['fa-camera'],
  'zoom-in': ['fa-magnifying-glass-plus', 'fa-search-plus'],
  'zoom-out': ['fa-magnifying-glass-minus', 'fa-search-minus'],
  'expand': ['fa-expand'],
  'chart-bar': ['fa-chart-bar', 'fa-chart-column'],
  'poll': ['fa-square-poll-vertical'],
  'checklist': ['fa-clipboard-list'],
  'right-left': ['fa-right-left', 'fa-exchange-alt'],
  'cake-candles': ['fa-cake-candles', 'fa-birthday-cake'],
  'globe': ['fa-globe'],
  'envelope-open-text': ['fa-envelope-open-text'],
  'user-pen': ['fa-user-pen', 'fa-user-edit'],
  'database': ['fa-database'],
  'circle-exclamation': ['fa-circle-exclamation', 'fa-exclamation-circle']
};

// 只在交互控件内替换兼有内容含义的符号；状态点、活动指示与专业天气类保持原样。
var SCOPED_CONTROL_ALIASES = {
  'cloud': ['fa-cloud'],
  'sun': ['fa-sun'],
  'moon': ['fa-moon']
};
var CONTROL_CONTEXTS = ['button', '[role="button"]', '.sidebar-nav'];

function systemSymbolStyles() {
  var selectors = [];
  var masks = [];
  function addMask(name, group) {
    selectors = selectors.concat(group);
    var uri = 'data:image/svg+xml,' + encodeURIComponent(systemSymbolSvg(name)).replace(/'/g, '%27');
    masks.push(group.join(',\n') + ' { --ci-system-symbol-mask: url("' + uri + '"); }');
  }
  Object.keys(CONTROL_ALIASES).forEach(function(name) {
    var group = [];
    CONTROL_ALIASES[name].forEach(function(alias) {
      group.push('#app .fa-solid.' + alias + '::before');
      group.push('#app .fa-regular.' + alias + '::before');
    });
    addMask(name, group);
  });
  Object.keys(SCOPED_CONTROL_ALIASES).forEach(function(name) {
    var group = [];
    SCOPED_CONTROL_ALIASES[name].forEach(function(alias) {
      CONTROL_CONTEXTS.forEach(function(context) {
        ['solid', 'regular'].forEach(function(weight) {
          group.push('#app ' + context + ' .fa-' + weight + '.' + alias + '::before');
          group.push('#app ' + context + '.fa-' + weight + '.' + alias + '::before');
        });
      });
    });
    addMask(name, group);
  });
  return '/* ClassIntra 自绘系统控件；统一 24px 画布与 1.75px 笔画。 */\n' +
    '@supports ((-webkit-mask-image: url("")) or (mask-image: url(""))) {\n' +
    selectors.join(',\n') + ' {\n' +
    '  content: ""; display: inline-block; width: 1em; height: 1em;\n' +
    '  vertical-align: -0.125em; background-color: currentColor;\n' +
    '  -webkit-mask: var(--ci-system-symbol-mask) center / contain no-repeat;\n' +
    '  mask: var(--ci-system-symbol-mask) center / contain no-repeat; mask-mode: alpha;\n' +
    '}\n' + masks.join('\n') + '\n}\n';
}

/** 每个文档仅安装一次，重复加载模块也不会重复插入；无文档时安全返回 null。 */
export function installSystemSymbols() {
  if (typeof document === 'undefined' || !document || !document.head) return null;
  var existing = document.getElementById(STYLE_ID);
  if (existing) return existing;
  var style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = systemSymbolStyles();
  document.head.appendChild(style);
  return style;
}
