// Shows a request to an AI provider in full, in titled parts: what would be sent now, and what produced
// each analysis. Every part is cut from the request itself, so the text shown is the text sent.
import { $, el } from './charts.js';
import { tx } from './i18n.js';

const DATA = {
  project: [tx`O projeto`, tx`O nome e os textos do formulário, como o consentimento. Dizem à IA o que é o estudo.`],
  what_the_researcher_wants_to_know: [tx`O que queres saber`, tx`O que escreveste na caixa «O que queres saber?».`],
  results: [tx`Resultados calculados pela página`, tx`Cada resultado tem uma referência, como Q12.3. A IA escreve a referência e a página põe o número.`],
  differences_between_groups: [tx`Diferenças entre grupos, calculadas pela página`, tx`No máximo 20, e só as que passam o teste estatístico.`],
  open_answers: [tx`Respostas dos inquiridos (não são da IA)`, tx`O que foi escrito nas perguntas abertas, no trabalho de campo. As respostas iguais vão juntas, e o número entre parênteses diz quantas vezes foram dadas.`],
  question: [tx`A pergunta do formulário`, ''],
};
DATA.answers = DATA.open_answers;
const START = new RegExp(`(?=^<(?:${Object.keys(DATA).join('|')})[ >])`, 'm');

// [{ title, help, text }] for { url, headers, body }. The data parts, joined, are exactly the message sent.
export function requestParts({ url, headers, body }) {
  const instructions = body.system ?? body.instructions;
  const input = body.messages?.[0].content ?? body.input;
  const { schema } = (body.output_config ?? body.text).format;
  const data = [];
  for (const text of input.split(START)) {
    const [title, help] = DATA[text.match(/^<(\w+)/)?.[1]] ?? [tx`Dados`, ''];
    if (data.at(-1)?.title === title) data.at(-1).text += text;
    else data.push({ title, help, text });
  }
  const above = new Map([[instructions, tx`(as instruções, acima)`], [input, tx`(os dados, acima)`], [schema, tx`(o formato, acima)`]]);
  return [
    { title: tx`Instruções à IA`, help: tx`O texto original, em inglês.`, text: instructions },
    ...data,
    { title: tx`Formato obrigatório da resposta`, help: tx`Os campos que a IA tem de preencher.`, text: JSON.stringify(schema, null, 2) },
    { title: tx`Modelo e parâmetros técnicos`, help: tx`A chave da API também segue, mas aqui fica oculta. O navegador junta os dados técnicos de qualquer pedido, como o endereço IP.`,
      text: `POST ${url}\n${Object.entries(headers).map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n${JSON.stringify(body, (_, v) => above.get(v) ?? v, 2)}` },
  ];
}

function drawRequest(host, sent) {
  const criteria = el('ul');
  criteria.append(...sent.criteria.map((c) => el('li', null, c)));
  host.replaceChildren(el('h4', null, tx`Critérios pedidos à IA, em resumo`), criteria);
  for (const { title, help, text } of requestParts(sent)) {
    host.append(el('h4', null, title));
    if (help) host.append(el('p', 'help', help));
    const box = el('pre', null, text.trimEnd());
    box.tabIndex = 0; // scrolls with the keyboard
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', title);
    host.append(box);
  }
}

const KINDS = {
  general: { button: tx`Analisar inquérito`, data: tx`Os resultados calculados pela página, as respostas abertas, os textos do formulário e o que escreveste em «O que queres saber?».` },
  answers: { button: tx`Analisar respostas`, data: tx`As respostas à pergunta escolhida, os textos do formulário e o que escreveste em «O que queres saber?».` },
};

function fill(kind, title, intro, sent) {
  $('#sentTitle').textContent = title;
  $('#sentIntro').textContent = intro;
  $('#sentData').textContent = KINDS[kind].data;
  drawRequest($('#sentRequest'), sent);
}

function open() {
  const dialog = $('#sent');
  if (dialog.open) return;
  dialog.showModal();
  dialog.scrollTop = 0;
}

// The request that the button would send now. `nextShown` says which one is open, so that new data redraws it.
export function showNext(kind, sent) {
  fill(kind, tx`O que vai ser enviado à IA`, tx`Isto só é enviado quando carregares em «${KINDS[kind].button}».`, sent);
  $('#sent').dataset.next = kind;
  open();
}
export const nextShown = () => ($('#sent').open && $('#sent').dataset.next) || null;

// Under an analysis: opens the request that produced it, and names the model that answered.
export function sentLink(kind, { sent, model }) {
  if (!sent) return el('p', 'note noprint', tx`O pedido enviado à IA para esta análise não ficou guardado neste navegador. Repete a análise para o ver.`);
  const link = el('button', 'textbtn', tx`O que foi enviado à IA?`);
  link.type = 'button';
  link.setAttribute('aria-haspopup', 'dialog');
  link.addEventListener('click', () => {
    fill(kind, tx`O que foi enviado à IA`, tx`Esta análise foi feita a partir deste pedido.${model ? tx` Respondeu o modelo ${model}.` : ''} O raciocínio interno da IA não é conhecido, só o que lhe foi pedido e dado.`, sent);
    $('#sent').dataset.next = '';
    open();
  });
  return link;
}
