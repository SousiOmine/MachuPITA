import React, { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Box, render, Text, useApp, useInput as useInkInput } from "ink";

export { Box, render, Text, useApp };

/** TTY でないときは入力を受け付けない（自動実行やパイプで raw mode にしない）。 */
export function useInput(
  handler: Parameters<typeof useInkInput>[0],
  options?: { isActive?: boolean },
): void {
  const isActive = (options?.isActive ?? true) && Boolean(process.stdin.isTTY);
  useInkInput(handler, { isActive });
}

/** 選択項目。 */
export interface SelectInputItem<T = string> {
  label: string;
  value: T;
}

/** 矢印キーで選択して Enter で決定する一覧。 */
export function SelectInput<T>({
  items,
  onSelect,
}: {
  items: SelectInputItem<T>[];
  onSelect: (item: SelectInputItem<T>) => void;
}) {
  const [index, setIndex] = useState(0);
  const indexRef = useRef(0);
  indexRef.current = Math.min(indexRef.current, Math.max(0, items.length - 1));
  const setBoth = (i: number) => {
    indexRef.current = i;
    setIndex(i);
  };

  useEffect(() => {
    if (indexRef.current >= items.length) {
      setBoth(Math.max(0, items.length - 1));
    }
  }, [items.length]);

  useInput((_input, key) => {
    if (items.length === 0) return;
    if (key.upArrow) {
      setBoth((indexRef.current - 1 + items.length) % items.length);
    } else if (key.downArrow) {
      setBoth((indexRef.current + 1) % items.length);
    } else if (key.return) {
      const item = items[indexRef.current];
      if (item) onSelect(item);
    }
  });

  return (
    <Box flexDirection="column">
      {items.map((item, i) => (
        <Text key={i} color={i === index ? "cyan" : undefined}>
          {i === index ? "> " : "  "}
          {item.label}
        </Text>
      ))}
    </Box>
  );
}

/** 1行のテキスト入力。Enter で onSubmit、Backspace で末尾を削除する。 */
export function TextInput({
  value,
  onChange,
  onSubmit,
  placeholder,
  mask,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: (value: string) => void;
  placeholder?: string;
  mask?: string;
}) {
  useInput((input, key) => {
    if (key.return) {
      onSubmit?.(value);
      return;
    }
    if (key.backspace || key.delete) {
      if (value.length > 0) onChange(value.slice(0, -1));
      return;
    }
    if (
      key.leftArrow || key.rightArrow || key.upArrow || key.downArrow ||
      key.escape || key.tab || key.pageDown || key.pageUp
    ) {
      return;
    }
    if (key.ctrl || key.meta) return;
    if (input) onChange(value + input);
  });

  if (value.length === 0) {
    return <Text dimColor>{placeholder ?? ""}</Text>;
  }
  return <Text>{mask ? mask.repeat(value.length) : value}</Text>;
}

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

/** 回転する待機表示。 */
export function Spinner() {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    const timer = setInterval(
      () => setFrame((f) => (f + 1) % SPINNER_FRAMES.length),
      80,
    );
    return () => clearInterval(timer);
  }, []);
  return <Text>{SPINNER_FRAMES[frame]}</Text>;
}

/** 進捗バー。 */
export function ProgressBar({
  value,
  maxValue = 100,
  width = 40,
}: {
  value: number;
  maxValue?: number;
  width?: number;
}) {
  const ratio = maxValue > 0
    ? Math.max(0, Math.min(1, value / maxValue))
    : 0;
  const filled = Math.round(ratio * width);
  return (
    <Text>
      {"█".repeat(filled)}
      {"░".repeat(Math.max(0, width - filled))}
    </Text>
  );
}

/** 小さな色付きラベル。 */
export function Badge({
  color,
  children,
}: {
  color?: string;
  children?: ReactNode;
}) {
  return <Text color={color} bold>[{children}]</Text>;
}
