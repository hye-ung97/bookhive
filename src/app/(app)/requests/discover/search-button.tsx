"use client";

import { useFormStatus } from "react-dom";
import { Icon } from "@/components/icon";

/** 뭐 읽지? 검색 칸의 [찾기]: yes24 응답을 기다리는 동안 "찾는 중…" (앞 결과는 새 결과가 올 때까지 흐리게 그대로: data-pending · globals.css) */
export function SearchButton() {
  const { pending } = useFormStatus();
  return (
    <button className="btn btn-primary" type="submit" disabled={pending} aria-busy={pending || undefined} data-pending={pending ? "" : undefined}>
      <Icon name="search" />
      <span className="sx-label">{pending ? "찾는 중…" : "찾기"}</span>
    </button>
  );
}
