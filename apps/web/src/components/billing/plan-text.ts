const compounds =
  /(?<!\p{L})(quy trình|bán hàng|điện thoại|công ty|máy bot|chuyển khoản|hóa đơn|học viên|đồng nghiệp|phòng ban|không gian|trang web|cùng lúc|mỗi ngày|cùng dùng|làm việc|tài khoản|miễn phí|doanh nghiệp|cá nhân|triển khai|dùng thử)(?!\p{L})/giu;

export function planText(text: string) {
  return text.replace(compounds, (phrase) => phrase.replace(" ", "\u00a0"));
}
