// The replies that stand in for the AI in the demo, written by hand for the invented study of demo-data.js. They
// cite the results as the AI does, by the references found in the request, so every figure shown is still computed
// by the page. Loaded only by demo.js. Pure functions: no DOM, no network.
import { OPEN, PROJECT } from './demo-data.js';

// Each theme: name, description, and which answers belong to it.
const THEMES = {
  [OPEN.households]: {
    summary: 'As respostas dividem-se pela geografia. Na serra pede-se que a água chegue à aldeia; no vale pede-se proteção para as hortas. Ninguém pede que a barragem não se faça.',
    meaning: 'O traçado da conduta e as regras de compensação decidem a aceitação do projeto. Convém apresentar os dois ao mesmo tempo, para nenhuma zona sentir que ficou para depois.',
    themes: [
      ['A água tem de chegar às aldeias da serra', 'Pede-se uma conduta, um depósito ou um compromisso escrito, porque é lá que a água falta.', /serra|depósito|aldeias de cima|por escrito|cá chegue/],
      ['As hortas do vale têm de ser protegidas ou compensadas antes da obra', 'Há quem prefira terra em vez de dinheiro.', /horta|terra/],
      ['O trabalho da obra deve ficar na região', 'É um pedido comum às duas zonas.', /Contratar/],
      ['A água tem de ter um preço que os reformados possam pagar', 'O pedido vem das aldeias da serra.', /preço/],
      ['O rio tem de correr todo o ano', 'A razão dada são os peixes.', /peixes/],
    ],
  },
  [OPEN.groups]: {
    summary: 'São poucas sessões, mas coincidem com as entrevistas. Na serra fala-se de sede e de filas; no vale fala-se de rega e de hortas.',
    meaning: 'A falta de água na serra é também um problema de cuidado aos mais velhos e de futuro da aldeia. Uma solução já para o próximo verão daria confiança.',
    themes: [
      ['No verão, a água da serra depende da cisterna e de filas no fontanário', 'Os mais velhos são quem tem mais dificuldade.', /cisterna|fontanário/],
      ['Sem água, os jovens não voltam', 'A água aparece ligada ao futuro da aldeia.', /jovens/],
      ['No vale, a conversa é sobre rega e hortas', 'Mulheres e homens dão prioridades diferentes.', /rega|hortas/],
    ],
  },
  [OPEN.nature]: {
    summary: 'As ameaças registadas são sobretudo locais e reversíveis: gado, caminhos e lixo nas margens. A falta de água no verão é a que a barragem pode agravar.',
    meaning: 'Vedar alguns troços e limpar as margens antes da obra são medidas simples. O caudal mínimo tem de ser decidido no projeto.',
    themes: [
      ['O gado e os caminhos estão a desfazer as margens', 'São danos que se podem travar já.', /Gado|Margem/],
      ['O lixo e as canas ocupam o lugar da vegetação natural', 'O lixo chega com as cheias.', /Lixo|Canas/],
      ['No verão o rio já tem pouca água', 'A água fica baixa e quente.', /Pouca água/],
      ['Há cães soltos perto das tocas', 'É uma perturbação direta para os animais.', /Cães/],
    ],
  },
};

const SHORT = 'Quanto tempo falta a água no verão?';
const CONCERN = 'Qual é a principal preocupação com o projeto?';
// cite(question, option) gives the reference of a result, and quote(start) that of an open answer.
const REPORTS = {
  'Agregados familiares': (cite, quote) => ({
    sample: 'Foram recebidas [N] submissões em aldeias do vale e da serra, incluindo algumas recusas. Os resultados descrevem quem foi entrevistado.',
    findings: [
      { title: 'A sede está na serra, longe do rio',
        text: `A água falta várias semanas em ${cite(SHORT, 'Várias semanas')} dos agregados, e o verão inteiro em ${cite(SHORT, 'O verão inteiro')}. Estes casos concentram-se nas aldeias da serra.`,
        meaning: 'Uma barragem que sirva só o vale deixa de fora quem mais precisa dela.', quotes: [quote('Levar a conduta')] },
      { title: 'Quem mais precisa da água receia não a receber',
        text: `A principal preocupação de ${cite(CONCERN, 'A água não chegar à aldeia')} dos agregados é a água não chegar à aldeia. Nas respostas abertas pede-se um compromisso escrito.`,
        meaning: 'O traçado da conduta é a primeira coisa a mostrar nas reuniões.', quotes: [quote('Garantir por escrito')] },
      { title: 'No vale, o custo do projeto mede-se em hortas',
        text: `O receio de perder terras aparece em ${cite(CONCERN, 'Perder terras')} dos agregados. Há quem prefira terra em vez de dinheiro.`,
        meaning: 'A compensação tem de estar definida antes da obra e incluir a troca de terrenos.', quotes: [quote('Trocar terra por terra')] },
    ],
    actions: [
      { action: 'Incluir a conduta para a serra na primeira fase', reason: 'É onde a água falta e onde há mais dúvidas sobre o projeto.' },
      { action: 'Publicar as regras de compensação antes de marcar terrenos', reason: 'Evita que o receio do vale se transforme em oposição.' },
      { action: 'Estudar uma tarifa para reformados', reason: `A pensão é a principal fonte de rendimento de ${cite('Qual é a principal fonte de rendimento?', 'Pensão')} dos agregados.` },
    ],
    limits: ['A amostra não foi sorteada: os resultados não devem ser generalizados a toda a região.', 'Há submissões com alertas de qualidade, que convém rever antes de decidir.'],
    headline: 'O projeto será aceite se a água chegar à serra e se as hortas do vale forem compensadas a tempo.',
    summary: 'A água falta onde o rio não passa. As aldeias da serra querem a barragem, mas duvidam que ela as sirva. As do vale querem a rega e receiam perder as hortas. As duas preocupações têm resposta no desenho do projeto, e é agora que sai mais barato resolvê-las.',
  }),
  'Sessões de grupo': (cite, quote) => ({
    sample: 'Foram feitas [N] sessões de grupo, nas mesmas aldeias das entrevistas. Cada uma regista o que várias pessoas disseram.',
    findings: [
      { title: 'Os grupos confirmam a divisão entre o vale e a serra',
        text: `Em ${cite(CONCERN, 'A água não chegar à aldeia')} das sessões, a maior preocupação é a água não chegar à aldeia. No vale fala-se de hortas.`,
        meaning: 'As reuniões devem ter uma mensagem para cada zona.', quotes: [quote('O fontanário seca')] },
      { title: 'A falta de água pesa mais sobre os mais velhos', text: 'Nas sessões da serra conta-se que falta ajuda para carregar a água da cisterna.',
        meaning: 'É preciso apoio na entrega de água até a conduta estar pronta.', quotes: [quote('No verão a cisterna')] },
    ],
    actions: [{ action: 'Organizar a entrega de água em casa dos mais velhos no próximo verão', reason: 'Responde a um problema atual e cria confiança.' }],
    limits: ['São poucas sessões, e uma sessão não representa a opinião de todos os participantes.'],
    headline: 'A água já é motivo de tensão na serra, e o projeto pode aliviá-la ou agravá-la.',
    summary: 'As sessões dizem o mesmo que as entrevistas e acrescentam as consequências: filas, discussões, idosos sem ajuda e jovens que não voltam.',
  }),
  'Fauna e flora': (cite, quote) => ({
    sample: 'São [N] registos de campo ao longo do rio. Mostram onde há sinais das espécies, não quantos animais existem.',
    findings: [
      { title: 'A lontra é a presença mais marcada do rio', text: `A lontra aparece em ${cite('Que espécie foi registada?', 'Lontra')} dos registos, quase sempre por pegadas ou dejetos.`,
        meaning: 'A barragem precisa de uma passagem para a fauna e de um caudal mínimo.', quotes: [quote('Pouca água')] },
      { title: 'As margens com árvores são o habitat a proteger',
        text: `É nelas que estão ${cite('Em que habitat?', 'Margem com árvores')} dos registos. O habitat está degradado em ${cite('Qual é o estado do habitat?', 'Degradado')} dos registos.`,
        meaning: 'Recuperar as margens degradadas pode compensar parte da área inundada.', quotes: [quote('Gado a beber')] },
    ],
    actions: [{ action: 'Fixar um caudal mínimo no verão', reason: 'É quando o rio já tem menos água.' }, { action: 'Vedar ao gado os troços mais degradados', reason: 'É uma medida simples, que pode começar antes da obra.' }],
    limits: ['Os registos são de uma só época do ano.', 'Há mais registos onde é mais fácil chegar à margem.'],
    headline: 'O rio está vivo, e as margens com árvores são o que mais importa salvar.',
    summary: 'A lontra e as aves do rio dependem das margens com árvores. As ameaças atuais têm solução simples. O caudal de verão é a decisão do projeto que mais pesa na natureza.',
  }),
};

// What the AI would answer to this request, as an object.
export function demoReply(input) {
  const lines = input.split('\n');
  const question = /<question>(.*)<\/question>/.exec(input)?.[1];
  if (question) {
    const { summary, meaning, themes } = THEMES[question];
    const answers = lines.map((l) => /^(\d+)\. (.*)$/.exec(l)).filter(Boolean);
    return { summary, meaning, themes: themes.map(([name, description, about]) => ({ name, description, answers: answers.filter((a) => about.test(a[2])).map((a) => Number(a[1])) })) };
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
