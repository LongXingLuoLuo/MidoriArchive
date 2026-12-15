import { useState, type MouseEvent } from "react";
import { Bookmark } from "lucide-react";
import { Button, toast } from "@/web/components/ui";
import { useFavoriteWorks } from "@/web/hooks/useFavoriteWorks";
import { cn } from "@/web/lib/utils";

export interface FavoriteWorkButtonProps {
  workId: string;
  title?: string;
  variant?: "overlay" | "button";
  className?: string;
}

export function FavoriteWorkButton({
  workId,
  title,
  variant = "overlay",
  className,
}: FavoriteWorkButtonProps) {
  const { isFavorite, toggleFavorite } = useFavoriteWorks();
  const [popTick, setPopTick] = useState(0);
  const favorited = isFavorite(workId);
  const shouldPop = popTick > 0 && favorited;
  const actionLabel = favorited ? "取消收藏" : "收藏作品";

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const nextFavorited = toggleFavorite(workId);
    if (nextFavorited) {
      setPopTick((prev) => prev + 1);
      toast.success(title ? `已收藏「${title}」` : "已收藏作品", {
        id: `favorite-work-${workId}`,
      });
    } else {
      toast.success(title ? `已取消收藏「${title}」` : "已取消收藏", {
        id: `favorite-work-${workId}`,
      });
    }
  };

  if (variant === "button") {
    return (
      <Button
        type="button"
        variant={favorited ? "secondary" : "ghost"}
        size="sm"
        aria-label={actionLabel}
        aria-pressed={favorited}
        title={actionLabel}
        onClick={handleClick}
        className={cn(
          "h-8 sm:h-7 px-2.5 gap-1.5 shrink-0 ui-press",
          favorited
            ? "border-line text-ink"
            : "text-ink-secondary hover:text-ink",
          className,
        )}
      >
        <Bookmark
          key={shouldPop ? popTick : "static"}
          className={cn(
            "size-3.5 shrink-0",
            favorited && "fill-current text-accent",
            shouldPop && "ui-bookmark-pop",
          )}
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <span>{favorited ? "已收藏" : "收藏"}</span>
      </Button>
    );
  }

  return (
    <button
      type="button"
      aria-label={actionLabel}
      aria-pressed={favorited}
      title={actionLabel}
      onClick={handleClick}
      className={cn(
        "absolute top-2 right-2 z-20 inline-flex size-8 items-center justify-center rounded-control ui-cover-favorite cursor-pointer transition-[opacity,color,background-color,border-color,transform] duration-150 ui-press ui-focus-ring",
        favorited
          ? "opacity-100 ui-cover-favorite-active"
          : "opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100",
        className,
      )}
    >
      <Bookmark
        key={shouldPop ? popTick : "static"}
        className={cn(
          "size-4 shrink-0",
          favorited && "fill-current",
          shouldPop && "ui-bookmark-pop",
        )}
        strokeWidth={1.75}
        aria-hidden="true"
      />
    </button>
  );
}
