"use client";

import { useSyncExternalStore } from "react";

/**
 * Tên hiển thị của khách ("Xin chào <tên>").
 * Khách là ẩn danh (BUSINESS_PROCESS: log khách chỉ lưu ID thiết bị, không lưu dữ liệu cá nhân — NĐ 13/2023),
 * nên tên chỉ lưu trong localStorage của chính thiết bị đó, KHÔNG gửi lên server.
 */
const KEY = "bn_guest_name";
const EVENT = "bn:guest-name";
export const GUEST_NAME_MAX = 30;

function read() {
    try {
        return window.localStorage.getItem(KEY) ?? "";
    } catch {
        return ""; // chế độ riêng tư / bị chặn storage
    }
}

function subscribe(onChange: () => void) {
    window.addEventListener(EVENT, onChange);
    window.addEventListener("storage", onChange);
    return () => {
        window.removeEventListener(EVENT, onChange);
        window.removeEventListener("storage", onChange);
    };
}

export function useGuestName() {
    return useSyncExternalStore(subscribe, read, () => "");
}

export function saveGuestName(value: string) {
    const name = value.replace(/\s+/g, " ").trim().slice(0, GUEST_NAME_MAX);
    try {
        if (name) window.localStorage.setItem(KEY, name);
        else window.localStorage.removeItem(KEY);
    } catch {
        // bỏ qua: không lưu được thì vẫn chào "quý khách"
    }
    window.dispatchEvent(new Event(EVENT));
}
