import { esc } from "./html.mjs";
import { lucide } from "./icons.mjs";

export function productShowcase(t, aiChips) {
  const a = t.aiPlus;
  const tr = (vi, en) => t.lang === "vi" ? vi : en;
  const message = (shape, who, line) => `<li><img width="36" height="36" src="/img/mascots/${shape}/jump-128.webp" alt=""><span><strong>${who}</strong>${line}</span></li>`;
  const frame = (name, body, heading, description) => `<article class="instrument ${name}"><div class="instrument-demo">${body}</div><div class="instrument-caption"><h3>${esc(heading)}</h3><p>${esc(description)}</p></div></article>`;
  const caption = i => [a.caps[i].title, a.caps[i].text];
  const chat = `<div class="mini-room"><div class="mini-bar">${lucide("users",16)}${tr("Nhóm ra mắt sản phẩm","Product launch team")}</div>
    <ol>${message("non",tr("Nghiên cứu","Research"),tr("Mình đã gom phản hồi thành ba câu hỏi khách hay gặp.","I found three questions customers keep asking."))}
    ${message("sen",tr("Nội dung","Editorial"),tr("Đã viết lại phần mở bài theo câu hỏi đầu tiên.","I rewrote the opening around their first question."))}</ol>
    <div class="mini-composer"><span>${tr("Nhắn cho nhóm…","Message the team…")}</span>${lucide("arrow-up",15)}</div></div>`;
  const model = `<div class="mini-field">${lucide("layers",18)}${tr("Kết nối AI","AI connections")}</div><div class="model-palette">${aiChips}</div>`;
  const day = tr("Thứ Hai – thứ Sáu","Monday – Friday");
  const schedule = `<div class="mini-schedule"><div class="mini-bar">${lucide("calendar-days",17)}${tr("Bản tin buổi sáng","Morning briefing")}</div><time datetime="07:30">07:30</time><span>${day}</span></div>`;
  const permission = `<div class="mini-decision">${lucide("shield-check",24)}<b>${tr("Gửi bản nháp cho khách?","Send the draft to the customer?")}</b><div><span>${tr("Từ chối","Decline")}</span><span>${tr("Cho phép","Allow")}</span></div></div>`;
  const files = `<div class="mini-files"><div class="mini-bar">${lucide("folder",17)}${tr("Tệp của bot","Bot files")}</div><span>${lucide("file-text",17)}${tr("Kế hoạch ra mắt.md","Launch plan.md")}</span><span>${lucide("file-text",17)}${tr("Phản hồi khách hàng.csv","Customer feedback.csv")}</span></div>`;
  return `<div class="product-bento">${frame("team-scene",chat,...caption(0))}
    ${frame("model-scene",model,tr("Chọn AI cho từng vai","Choose AI for each role"),a.brain.text)}
    ${frame("clock-scene",schedule,...caption(2))}
    ${frame("approval-scene",permission,...caption(5))}
    ${frame("files-scene",files,...caption(1))}
    <div class="instrument-notes">${[3,4].map(i=>`<div>${lucide(a.caps[i].icon,18)}<span><strong>${esc(a.caps[i].title)}</strong>${esc(a.caps[i].text)}</span></div>`).join("")}</div></div>`;
}
