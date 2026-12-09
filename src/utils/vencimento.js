// Vencimento padrão dos boletos de anuidade: 15/12 do ano atual ou, se essa
// data já passou, 15/12 do ano seguinte (mesma regra da API). Formato
// yyyy-mm-dd, o que o <input type="date"> e a API esperam.
export function vencimentoPadraoISO(hoje = new Date()) {
  const ano = hoje.getFullYear();
  const limite = new Date(ano, 11, 15);
  const hojeSemHora = new Date(ano, hoje.getMonth(), hoje.getDate());

  return `${hojeSemHora <= limite ? ano : ano + 1}-12-15`;
}
