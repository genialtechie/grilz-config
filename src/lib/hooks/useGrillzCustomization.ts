import { useCallback, useState } from 'react';
import { ToothCustomization } from '../types';

export const baseToothState: ToothCustomization = {
  material: 'default',
  color: '#f5f5f2',
  hasDiamonds: false,
};

const centeredTop = (count: number) => {
  const start = Math.floor((16 - count) / 2);
  return Array.from({ length: count }, (_, index) => start + index);
};

const centeredSet = (teethPerRow: number) => {
  const start = Math.floor((16 - teethPerRow) / 2);
  const top = Array.from({ length: teethPerRow }, (_, index) => start + index);
  const bottom = Array.from(
    { length: teethPerRow },
    (_, index) => 16 + start + index,
  );
  return [...top, ...bottom];
};

export const useGrillzCustomization = (initialTeeth?: number[]) => {
  const [selectedTeeth, setSelectedTeeth] = useState<number[]>(() => initialTeeth ?? centeredSet(6));

  const toggleToothSelection = useCallback((index: number) => {
    setSelectedTeeth((previous) =>
      previous.includes(index)
        ? previous.filter((toothIndex) => toothIndex !== index)
        : [...previous, index].sort((a, b) => a - b),
    );
  }, []);

  // Sets how many teeth are covered in one row (centred), keeping the other row.
  const setRowCount = useCallback((row: 'top' | 'bottom', count: number) => {
    setSelectedTeeth((previous) => {
      const keep = previous.filter((index) => (row === 'top' ? index >= 16 : index < 16));
      const rowTeeth = centeredTop(Math.max(0, Math.min(16, count))).map((index) => (row === 'top' ? index : index + 16));
      return [...keep, ...rowTeeth].sort((a, b) => a - b);
    });
  }, []);

  const clearAllTeeth = useCallback(() => setSelectedTeeth([]), []);

  const resetAll = useCallback(() => {
    setSelectedTeeth(centeredSet(6));
  }, []);

  return {
    selectedTeeth,
    toggleToothSelection,
    setRowCount,
    clearAllTeeth,
    resetAll,
    /** Puts back a whole selection (undo, a restored design). */
    setSelectedTeeth,
  };
};
