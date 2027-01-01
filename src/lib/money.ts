const mxn = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" });

export function formatMXN(amount: number) {
  return `${mxn.format(amount)} MXN`;
}
