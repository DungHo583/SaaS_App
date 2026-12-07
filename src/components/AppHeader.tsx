import { faBars, faCartShopping, faPen } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { RefObject } from "react";

type AppHeaderProps = {
    restaurantName: string;
    tableName: string | null;
    guestName: string;
    itemCount: number;
    onEditName: () => void;
    navDialogRef: RefObject<HTMLDialogElement | null>;
    cartDialogRef: RefObject<HTMLDialogElement | null>;
};

export default function AppHeader({ restaurantName, tableName, guestName, itemCount, onEditName, navDialogRef, cartDialogRef }: AppHeaderProps) {
    return (
        <header className="mb-4 flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
                <button
                    className="grid size-11 shrink-0 place-items-center rounded-xl border border-[#eee3d7] bg-white text-xl text-[#4a2d22]"
                    type="button"
                    aria-label="Mở menu điều hướng"
                    aria-haspopup="dialog"
                    onClick={() => navDialogRef.current?.showModal()}
                >
                    <FontAwesomeIcon icon={faBars} />
                </button>
                <div className="min-w-0">
                    <p className="mb-0.5 truncate text-xs text-[#806d62]">{restaurantName}{tableName ? ` · ${tableName}` : ""}</p>
                    <h1 className="text-xl font-bold text-[#4a2d22] sm:text-2xl">
                        <button
                            type="button"
                            onClick={onEditName}
                            aria-haspopup="dialog"
                            title="Đổi tên hiển thị"
                            className="flex max-w-full items-center gap-2 text-left"
                        >
                            <span className="truncate">Xin chào {guestName || "quý khách"}</span>
                            <FontAwesomeIcon icon={faPen} className="shrink-0 text-xs text-[#b9aca2]" aria-hidden="true" />
                        </button>
                    </h1>
                </div>
            </div>

            <button
                className="relative grid size-11 shrink-0 place-items-center rounded-xl bg-[#4a2d22] text-lg text-white"
                type="button"
                aria-haspopup="dialog"
                aria-label={`Giỏ hàng: ${itemCount} món`}
                onClick={() => cartDialogRef.current?.showModal()}
            >
                <FontAwesomeIcon icon={faCartShopping} />
                {itemCount > 0 && (
                    <span className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-[#ef7d32] px-1 text-[0.7rem] font-bold leading-none text-white ring-2 ring-[#fffaf3]" aria-hidden="true">
                        {itemCount > 99 ? "99+" : itemCount}
                    </span>
                )}
            </button>
        </header>
    );
}
