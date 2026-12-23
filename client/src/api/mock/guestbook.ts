// 방명록에 남긴 글을 서버처럼 첫 쪽 표 맨 위에 끼운다. 답글을 고르는 일은 서버 몫이라 흉내 내지 않는다.
const esc = (t: string): string => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export const GUEST_PAGE = "hp_guestbook";
export type GuestRow = readonly [handle: string, date: string, text: string];

/** rows는 새것부터 */
export function withGuests(html: string, rows: readonly GuestRow[]): string {
  const added = rows.map((r) => `<tr>${r.map((v) => `<td>${esc(v)}</td>`).join("")}</tr>`).join("");
  return html.replace("</th></tr>", () => `</th></tr>${added}`);
}
