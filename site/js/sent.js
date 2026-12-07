// Shows a request to an AI provider in full, in titled parts: what would be sent now, and what produced
// each analysis. Every part is cut from the request itself, so the text shown is the text sent.
import { el } from './charts.js';

const DATA = {
  project: ['O projeto', 'O nome e os textos do formulário, como o consentimento. Dizem à IA o que é o estudo.'],
  what_the_researcher_wants_to_know: ['O que quer saber', 'O que escreveu na caixa «O que quer saber?».'],
  results: ['Resultados calculados pela página', 'Cada resultado tem uma referência, como Q12.3. A IA escreve a referência e a página põe o número.'],
  differences_between_groups: ['Diferenças entre grupos, calculadas pela página', 'No máximo 20, e só as que passam o teste estatístico.'],
  open_answers: ['Respostas dos inquiridos (não são da IA)', 'O que foi escrito nas perguntas abertas, no trabalho de campo. As respostas iguais vão juntas, e o número entre parênteses diz quantas vezes foram dadas.'],
  question: ['A pergunta do formulário', ''],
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
    const [title, help] = DATA[text.match(/^<(\w+)/)?.[1]] ?? ['Dados', ''];
    if (data.at(-1)?.title === title) data.at(-1).text += text;
    else data.push({ title, help, text });
  }
  const above = new Map([[instructions, '(as instruções, acima)'], [input, '(os dados, acima)'], [schema, '(o formato, acima)']]);
  return [
    { title: 'Instruções à IA', help: 'O texto original, em inglês.', text: instructions },
    ...data,
    { title: 'Formato obrigatório da resposta', help: 'Os campos que a IA tem de preencher.', text: JSON.stringify(schema, null, 2) },
    { title: 'Modelo e parâmetros técnicos', help: 'A chave da API também segue, mas aqui fica oculta. O navegador junta os dados técnicos de qualquer pedido, como o endereço IP.',
      text: `POST ${url}\n${Object.entries(headers).map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n${JSON.stringify(body, (_, v) => above.get(v) ?? v, 2)}` },
  ];
}

export function drawRequest(host, sent) {
  const criteria = el('ul');
  criteria.append(...sent.criteria.map((c) => el('li', null, c)));
  host.replaceChildren(el('h4', null, 'Critérios pedidos à IA, em resumo'), criteria);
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

// Under an analysis: the request that produced it, and the model that answered. Drawn when opened.
export function howMade({ sent, model }) {
  const box = el('details', 'more');
  const host = el('div', 'request');
  box.append(el('summary', null, 'Como foi gerada'));
  if (!sent) {
    box.append(el('p', 'help', 'O pedido desta análise não ficou guardado neste navegador. Repita a análise para o ver.'));
    return box;
  }
  box.append(el('p', 'help', `Este é o pedido completo que deu origem a esta análise.${model ? ` Respondeu o modelo ${model}.` : ''} O raciocínio interno da IA não é conhecido, só o que lhe foi pedido e dado.`), host);
  box.addEventListener('toggle', () => { if (box.open && !host.firstChild) drawRequest(host, sent); });
  return box;
}
