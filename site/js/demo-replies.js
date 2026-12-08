// The replies that stand in for the AI in the demo, written by hand for the invented study of demo-data.js. They
// cite the results as the AI does, by the references found in the request, so every figure shown is still computed
// by the page. Loaded only by demo.js. Pure functions: no DOM, no network.
import { OPEN, PROJECT } from './demo-data.js';
import { inPortuguese, tx } from './i18n.js';

// Each theme: name, description, and which answers belong to it, by their Portuguese text.
const THEMES = {
  [OPEN.households]: {
    summary: tx`As respostas dividem-se pela geografia. Na serra pede-se que a água chegue à aldeia; no vale pede-se proteção para as hortas. Ninguém pede que a barragem não se faça.`,
    meaning: tx`O traçado da conduta e as regras de compensação decidem a aceitação do projeto. Convém apresentar os dois ao mesmo tempo, para nenhuma zona sentir que ficou para depois.`,
    themes: [
      [tx`A água tem de chegar às aldeias da serra`, tx`Pede-se uma conduta, um depósito ou um compromisso escrito, porque é lá que a água falta.`, /serra|depósito|aldeias de cima|por escrito|cá chegue/],
      [tx`As hortas do vale têm de ser protegidas ou compensadas antes da obra`, tx`Há quem prefira terra em vez de dinheiro.`, /horta|terra/],
      [tx`O trabalho da obra deve ficar na região`, tx`É um pedido comum às duas zonas.`, /Contratar/],
      [tx`A água tem de ter um preço que os reformados possam pagar`, tx`O pedido vem das aldeias da serra.`, /preço/],
      [tx`O rio tem de correr todo o ano`, tx`A razão dada são os peixes.`, /peixes/],
    ],
  },
  [OPEN.groups]: {
    summary: tx`São poucas sessões, mas coincidem com as entrevistas. Na serra fala-se de sede e de filas; no vale fala-se de rega e de hortas.`,
    meaning: tx`A falta de água na serra é também um problema de cuidado aos mais velhos e de futuro da aldeia. Uma solução já para o próximo verão daria confiança.`,
    themes: [
      [tx`No verão, a água da serra depende da cisterna e de filas no fontanário`, tx`Os mais velhos são quem tem mais dificuldade.`, /cisterna|fontanário/],
      [tx`Sem água, os jovens não voltam`, tx`A água aparece ligada ao futuro da aldeia.`, /jovens/],
      [tx`No vale, a conversa é sobre rega e hortas`, tx`Mulheres e homens dão prioridades diferentes.`, /rega|hortas/],
    ],
  },
  [OPEN.nature]: {
    summary: tx`As ameaças registadas são sobretudo locais e reversíveis: gado, caminhos e lixo nas margens. A falta de água no verão é a que a barragem pode agravar.`,
    meaning: tx`Vedar alguns troços e limpar as margens antes da obra são medidas simples. O caudal mínimo tem de ser decidido no projeto.`,
    themes: [
      [tx`O gado e os caminhos estão a desfazer as margens`, tx`São danos que se podem travar já.`, /Gado|Margem/],
      [tx`O lixo e as canas ocupam o lugar da vegetação natural`, tx`O lixo chega com as cheias.`, /Lixo|Canas/],
      [tx`No verão o rio já tem pouca água`, tx`A água fica baixa e quente.`, /Pouca água/],
      [tx`Há cães soltos perto das tocas`, tx`É uma perturbação direta para os animais.`, /Cães/],
    ],
  },
};

const SHORT = tx`Quanto tempo falta a água no verão?`;
const CONCERN = tx`Qual é a principal preocupação com o projeto?`;
// cite(question, option) gives the reference of a result, and quote(start) that of an open answer.
const REPORTS = {
  [tx`Agregados familiares`]: (cite, quote) => ({
    sample: tx`Foram recebidas [N] submissões em aldeias do vale e da serra, incluindo algumas recusas. Os resultados descrevem quem foi entrevistado.`,
    findings: [
      { title: tx`A sede está na serra, longe do rio`,
        text: tx`A água falta várias semanas em ${cite(SHORT, tx`Várias semanas`)} dos agregados, e o verão inteiro em ${cite(SHORT, tx`O verão inteiro`)}. Estes casos concentram-se nas aldeias da serra.`,
        meaning: tx`Uma barragem que sirva só o vale deixa de fora quem mais precisa dela.`, quotes: [quote(tx`Levar a conduta`)] },
      { title: tx`Quem mais precisa da água receia não a receber`,
        text: tx`A principal preocupação de ${cite(CONCERN, tx`A água não chegar à aldeia`)} dos agregados é a água não chegar à aldeia. Nas respostas abertas pede-se um compromisso escrito.`,
        meaning: tx`O traçado da conduta é a primeira coisa a mostrar nas reuniões.`, quotes: [quote(tx`Garantir por escrito`)] },
      { title: tx`No vale, o custo do projeto mede-se em hortas`,
        text: tx`O receio de perder terras aparece em ${cite(CONCERN, tx`Perder terras`)} dos agregados. Há quem prefira terra em vez de dinheiro.`,
        meaning: tx`A compensação tem de estar definida antes da obra e incluir a troca de terrenos.`, quotes: [quote(tx`Trocar terra por terra`)] },
    ],
    actions: [
      { action: tx`Incluir a conduta para a serra na primeira fase`, reason: tx`É onde a água falta e onde há mais dúvidas sobre o projeto.` },
      { action: tx`Publicar as regras de compensação antes de marcar terrenos`, reason: tx`Evita que o receio do vale se transforme em oposição.` },
      { action: tx`Estudar uma tarifa para reformados`, reason: tx`A pensão é a principal fonte de rendimento de ${cite(tx`Qual é a principal fonte de rendimento?`, tx`Pensão`)} dos agregados.` },
    ],
    limits: [tx`A amostra não foi sorteada: os resultados não devem ser generalizados a toda a região.`, tx`Há submissões com alertas de qualidade, que convém rever antes de decidir.`],
    headline: tx`O projeto será aceite se a água chegar à serra e se as hortas do vale forem compensadas a tempo.`,
    summary: tx`A água falta onde o rio não passa. As aldeias da serra querem a barragem, mas duvidam que ela as sirva. As do vale querem a rega e receiam perder as hortas. As duas preocupações têm resposta no desenho do projeto, e é agora que sai mais barato resolvê-las.`,
  }),
  [tx`Sessões de grupo`]: (cite, quote) => ({
    sample: tx`Foram feitas [N] sessões de grupo, nas mesmas aldeias das entrevistas. Cada uma regista o que várias pessoas disseram.`,
    findings: [
      { title: tx`Os grupos confirmam a divisão entre o vale e a serra`,
        text: tx`Em ${cite(CONCERN, tx`A água não chegar à aldeia`)} das sessões, a maior preocupação é a água não chegar à aldeia. No vale fala-se de hortas.`,
        meaning: tx`As reuniões devem ter uma mensagem para cada zona.`, quotes: [quote(tx`O fontanário seca`)] },
      { title: tx`A falta de água pesa mais sobre os mais velhos`, text: tx`Nas sessões da serra conta-se que falta ajuda para carregar a água da cisterna.`,
        meaning: tx`É preciso apoio na entrega de água até a conduta estar pronta.`, quotes: [quote(tx`No verão a cisterna`)] },
    ],
    actions: [{ action: tx`Organizar a entrega de água em casa dos mais velhos no próximo verão`, reason: tx`Responde a um problema atual e cria confiança.` }],
    limits: [tx`São poucas sessões, e uma sessão não representa a opinião de todos os participantes.`],
    headline: tx`A água já é motivo de tensão na serra, e o projeto pode aliviá-la ou agravá-la.`,
    summary: tx`As sessões dizem o mesmo que as entrevistas e acrescentam as consequências: filas, discussões, idosos sem ajuda e jovens que não voltam.`,
  }),
  [tx`Fauna e flora`]: (cite, quote) => ({
    sample: tx`São [N] registos de campo ao longo do rio. Mostram onde há sinais das espécies, não quantos animais existem.`,
    findings: [
      { title: tx`A lontra é a presença mais marcada do rio`, text: tx`A lontra aparece em ${cite(tx`Que espécie foi registada?`, tx`Lontra`)} dos registos, quase sempre por pegadas ou dejetos.`,
        meaning: tx`A barragem precisa de uma passagem para a fauna e de um caudal mínimo.`, quotes: [quote(tx`Pouca água`)] },
      { title: tx`As margens com árvores são o habitat a proteger`,
        text: tx`É nelas que estão ${cite(tx`Em que habitat?`, tx`Margem com árvores`)} dos registos. O habitat está degradado em ${cite(tx`Qual é o estado do habitat?`, tx`Degradado`)} dos registos.`,
        meaning: tx`Recuperar as margens degradadas pode compensar parte da área inundada.`, quotes: [quote(tx`Gado a beber`)] },
    ],
    actions: [{ action: tx`Fixar um caudal mínimo no verão`, reason: tx`É quando o rio já tem menos água.` }, { action: tx`Vedar ao gado os troços mais degradados`, reason: tx`É uma medida simples, que pode começar antes da obra.` }],
    limits: [tx`Os registos são de uma só época do ano.`, tx`Há mais registos onde é mais fácil chegar à margem.`],
    headline: tx`O rio está vivo, e as margens com árvores são o que mais importa salvar.`,
    summary: tx`A lontra e as aves do rio dependem das margens com árvores. As ameaças atuais têm solução simples. O caudal de verão é a decisão do projeto que mais pesa na natureza.`,
  }),
};

// What the AI would answer to this request, as an object.
export function demoReply(input) {
  const lines = input.split('\n');
  const question = /<question>(.*)<\/question>/.exec(input)?.[1];
  if (question) {
    const { summary, meaning, themes } = THEMES[question];
    const answers = lines.map((l) => /^(\d+)\. (.*)$/.exec(l)).filter(Boolean);
    return { summary, meaning, themes: themes.map(([name, description, about]) => ({ name, description, answers: answers.filter((a) => about.test(inPortuguese(a[2]))).map((a) => Number(a[1])) })) };
  }
  const refOf = (start, text) => {
    const line = lines.find((l) => l.startsWith(start) && l.slice(l.indexOf(' ', start.length) + 1).startsWith(text));
    if (!line) throw new Error(`Not in the request: ${text}`);
    return line.trim().split(' ')[0];
  };
  const cite = (label, option) => `[${refOf(`  ${refOf('Q', `${label} [`)}`, `${option}: `)}]`;
  const quote = (start) => refOf('  T', start);
  return REPORTS[Object.keys(REPORTS).find((title) => input.includes(`Survey: ${PROJECT} - ${title}\n`))](cite, quote);
}
