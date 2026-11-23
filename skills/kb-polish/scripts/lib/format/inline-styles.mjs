/**
 * inline-styles.mjs — 把样式 dict 拍平到 HTML style 属性
 *
 * 设计：从 xiaohu-wechat-format/themes/*.json 移植（蛇形键），
 * 自动转换为 CSS 属性（短横线格式）。
 *
 * 输入样式 dict：
 *   { font_size: '26px', font_weight: '700', border_left: '5px solid #xxx' }
 * 输出字符串：
 *   'font-size:26px;font-weight:700;border-left:5px solid #xxx'
 *
 * 同时支持 dark_mode 适配：返回 data-darkmode-* 属性列表。
 */

const KEY_MAP = {
  font_size: "font-size",
  font_weight: "font-weight",
  font_family: "font-family",
  font_style: "font-style",
  line_height: "line-height",
  letter_spacing: "letter-spacing",
  text_align: "text-align",
  text_decoration: "text-decoration",
  text_transform: "text-transform",
  word_break: "word-break",
  word_wrap: "word-wrap",
  white_space: "white-space",
  background_color: "background-color",
  background: "background",
  border: "border",
  border_radius: "border-radius",
  border_top: "border-top",
  border_bottom: "border-bottom",
  border_left: "border-left",
  border_right: "border-right",
  border_color: "border-color",
  border_style: "border-style",
  border_width: "border-width",
  border_spacing: "border-spacing",
  border_collapse: "border-collapse",
  margin: "margin",
  margin_top: "margin-top",
  margin_bottom: "margin-bottom",
  margin_left: "margin-left",
  margin_right: "margin-right",
  padding: "padding",
  padding_top: "padding-top",
  padding_bottom: "padding-bottom",
  padding_left: "padding-left",
  padding_right: "padding-right",
  color: "color",
  width: "width",
  height: "height",
  min_width: "min-width",
  max_width: "max-width",
  display: "display",
  overflow: "overflow",
  overflow_x: "overflow-x",
  box_shadow: "box-shadow",
  vertical_align: "vertical-align",
  list_style: "list-style",
  list_style_position: "list-style-position",
  list_style_type: "list-style-type",
  list_style_image: "list-style-image",
  flex: "flex",
  flex_direction: "flex-direction",
  flex_wrap: "flex-wrap",
  justify_content: "justify-content",
  align_items: "align-items",
  align_self: "align-self",
  position: "position",
  top: "top",
  right: "right",
  bottom: "bottom",
  left: "left",
  z_index: "z-index",
  opacity: "opacity",
  cursor: "cursor",
  outline: "outline",
  outline_color: "outline-color",
  outline_style: "outline-style",
  outline_width: "outline-width",
  transition: "transition",
  transform: "transform",
  transform_origin: "transform-origin",
  animation: "animation",
  fill: "fill",
  stroke: "stroke",
};

/**
 * 把单个样式 dict 转为 CSS 字符串
 * @param {Record<string, string|number>} styles
 * @returns {string}
 */
export function flattenStyle(styles) {
  if (!styles || typeof styles !== "object") return "";
  const parts = [];
  for (const [key, value] of Object.entries(styles)) {
    if (value === null || value === undefined || value === "") continue;
    const cssKey = KEY_MAP[key] || key.replace(/_/g, "-");
    parts.push(`${cssKey}:${value}`);
  }
  return parts.join(";");
}

/**
 * HTML attr 值转义（防 XSS & 破裂）
 */
export function escapeAttr(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * HTML text 内容转义
 */
export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * wrapper 整体 style（含 darkmode）
 */
export function wrapperStyle(theme) {
  const dark = theme.dark_mode?.wrapper?.bgcolor || "";
  const darkAttr = dark ? ` data-darkmode-bgcolor="${escapeAttr(dark)}"` : "";
  return `${flattenStyle(theme.styles?.wrapper || {})}${darkAttr}`;
}
