// qrcode-generator 2.0.4 (MIT, Kazuhiko Arase), nur der genutzte Teil
declare function qrcode(typeNumber: number, errorCorrectionLevel: 'L' | 'M' | 'Q' | 'H'): {
  addData(data: string): void;
  make(): void;
  getModuleCount(): number;
  isDark(row: number, col: number): boolean;
};
export default qrcode;
