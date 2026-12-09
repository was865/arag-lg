import { useState } from "react";

/**
 * 画面を開いた後に値が変わった回数。最初の値では 0 のまま（開いた時点の状態は動かさない）。
 * 変わるたびに 1 増えるので、key に使うと一度きりの動きをやり直せる。
 */
export function useLiveChange<T>(value: T): number {
  const [prev, setPrev] = useState(value);
  const [count, setCount] = useState(0);
  if (!Object.is(prev, value)) {
    setPrev(value);
    setCount(count + 1);
  }
  return count;
}
