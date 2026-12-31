# Arquitetura do Palimpsesto

## 1. Decisões principais

### Tecnologia: React + TypeScript empacotados com Capacitor (Android)

| Alternativa | Por que não (para esta versão) |
|---|---|
| Kotlin + Jetpack Compose | Melhor integração nativa, mas o ciclo de desenvolvimento e verificação visual é muito mais lento, e o sistema de temas personalizáveis em tempo real é mais trabalhoso. Para um app de formulários, textos e gráficos, o ganho de desempenho não compensa. |
| Flutter | Boa opção, mas exigiria reescrever toda a camada visual em widgets e adicionar um ecossistema extra (Dart). |
| React Native / Expo | Mais peças móveis (Metro, módulos nativos, Hermes) e builds mais frágeis para um app que não precisa de desempenho gráfico nativo. |
| **Capacitor + web** ✔ | Interface com CSS de verdade (tokens de design, tipografia, temas instantâneos), gráficos em SVG sem bibliotecas, testes de lógica e de interface rodando no Node/Chromium, e um APK pequeno (~4 MB). O conteúdo é empacotado no APK: nada é carregado da rede. |

### Armazenamento: documento JSON local, com gravação atômica

Em vez de SQLite, os dados vivem num único documento validado (`AppData`), mantido em memória
e gravado na área privada do app (`Directory.Data`).

- **Por quê:** o volume é pequeno (10 anos de uso intenso ≈ poucos MB); consultas são
  filtros simples; o arquivo local tem *o mesmo modelo do backup*, então exportar, importar,
  migrar e validar usam um único código, testado. Transações são naturais: cada alteração
  produz um novo documento validado, gravado de uma vez.
- **Segurança da gravação:** escreve em `.tmp`, confere o conteúdo, remove o antigo e renomeia.
  Na leitura, se o principal faltar, usa o `.tmp`. A cada sessão, o último arquivo bom é copiado
  para `data.prev.json`; se o principal estiver corrompido, o app recupera dessa cópia e guarda
  o arquivo danificado à parte (`corrupt-*`) — e avisa o usuário.
- **Gravações serializadas e com *debounce*** (350 ms), com `flush()` ao pausar o app.
- **Limite conhecido:** como o documento é regravado por inteiro, a abordagem é adequada até
  dezenas de MB. A camada `StorageAdapter`/`Store` isola isso; migrar para SQLite no futuro não
  afeta as telas.

### Segurança e privacidade

- **Nenhuma conexão externa:** o código não acessa a rede e a política de segurança da página
  (`connect-src 'self'`, `default-src 'self'`) bloqueia qualquer endereço de fora. A permissão
  `INTERNET` permanece no manifesto porque o WebView do Capacitor a usa para servir o próprio
  conteúdo empacotado (`https://localhost`); removê-la é uma melhoria a validar em aparelho real.
- `allowBackup="false"` + regras de extração: os dados não vão para o backup do Google nem para
  transferências entre aparelhos ou `adb backup`.
- **Bloqueio por PIN** (4–8 dígitos), guardado apenas como hash PBKDF2-SHA256 (210 000 iterações,
  sal aleatório), comparação em tempo constante, espera crescente após 5 erros. **Biometria**
  (plugin nativo próprio, `BiometricPrompt`) como atalho. Rebloqueio configurável ao voltar do
  segundo plano.
- **Tela privada** (`FLAG_SECURE`), ativada por padrão: oculta o conteúdo no seletor de apps e
  bloqueia capturas de tela.
- **Backups cifrados** com senha (PBKDF2 600 000 iterações + AES-256-GCM).
- **Apagar tudo** remove arquivos principais, cópias e configurações.
- **Decisão consciente:** o arquivo local **não** é cifrado pelo app nesta versão. Ele já está
  protegido pelo isolamento de apps do Android e pela criptografia de armazenamento do próprio
  aparelho. Cifrá-lo com chave do Keystore exigiria testes em aparelhos reais (há relatos de
  perda de chaves em alguns fabricantes) — e perder o diário de alguém é o pior resultado
  possível. Fica como melhoria planejada (ver README).
- O CSP do `index.html` proíbe qualquer conexão externa também no nível da página.

### Sistema de temas: tokens derivados com contraste garantido

Cada tema (pronto ou personalizado) define seis cores — principal, destaque, fundo,
superfície e dois complementos — além de raio dos cantos, estilo dos cartões e fonte dos
títulos. `deriveTokens()` calcula ~35 tokens (texto, texto secundário, bordas, preenchimentos
de botão, cores da escala de humor e de energia…) e **ajusta** automaticamente o que for
preciso para atingir os contrastes WCAG:

| Uso | Mínimo |
|---|---|
| Texto principal sobre fundo/cartão | 7:1 (alvo 9:1) |
| Texto secundário e terciário | 4,5:1 |
| Cor principal/destaque usada como texto | 4,5:1 |
| Rótulo sobre botão preenchido | 4,5:1 |
| Bordas de campos e cores da escala de humor | 3:1 |

Fundos de tom médio (que não permitem texto legível em nenhuma cor) são clareados ou
escurecidos. O editor mostra o relatório de contraste e avisa quando algo foi ajustado.
Os tokens viram variáveis CSS em `<html>`, então a troca de tema é instantânea em todas as
telas. As prévias da galeria e do editor aplicam os tokens só num elemento.
Testes (`tests/themes.test.ts`) verificam todos os temas nos modos claro e escuro.

## 2. Organização das telas

O documento original propunha cinco áreas. A proposta foi mantida em espírito, mas
reorganizada para eliminar redundâncias:

| Aba | Conteúdo | Origem no pedido |
|---|---|---|
| **Hoje** | Registro rápido do humor (um toque), registros do dia, cartas que chegaram, situações próximas, uma "camada antiga" para reler, uma pergunta opcional, atalhos (inclusive "Para dias difíceis") | nova |
| **Diário** | Linha do tempo de humor e experiências, calendário emocional, filtros (tipo, período, valência, emoções, texto) | Área 3 |
| **Mapa** — *quem sou* | Fichas temáticas + Descobertas | Áreas 1 e 4.1–4.2 |
| **Guia** — *como cuidar de mim* | Repertório (faz bem / estratégias / desgasta), Situações, Cartas | Áreas 2 e 4.3–4.4 |
| **Trajetória** | Distribuições, evolução, energia, indicadores, emoções, contextos, repertório, descobertas, padrões, relatório | Área 5 |

Ajustes ficam no ícone de engrenagem da aba Hoje.

Mudanças importantes em relação ao pedido:

1. **"Meu Mapa" e "Mapa do autoconhecimento" foram unificados.** As fichas (Identidade,
   Preferências, Necessidades…) e as coleções de perguntas se sobrepunham ("Como me defino?"
   aparecia nos dois). Agora existe uma única biblioteca: cada ficha é uma coleção de perguntas
   + anotações livres. Responder uma pergunta preenche a ficha. São 10 fichas e 80 perguntas
   iniciais; o usuário cria fichas e perguntas próprias, favorita, oculta e responde no seu ritmo.
2. **Repertório com três tipos num só modelo.** "O que me faz bem", "Estratégias" e "O que me
   prejudica" são o mesmo tipo de item com `kind` diferente. Qualquer item que ajuda pode
   receber **usos avaliados por contexto** — a avaliação ("funcionou", "piorou"…) pertence ao
   *uso*, não ao item, porque uma estratégia pode funcionar num contexto e não em outro.
3. **Marcadores como fio condutor.** Um vocabulário livre de marcadores ("tempo só", "viagem",
   "encontro social") aparece em registros, experiências, itens, usos, descobertas, notas, cartas
   e situações. É isso que permite às Situações reunir o que importa e à Trajetória encontrar
   padrões, sem formulários adicionais.
4. **"Dia difícil" é uma situação recorrente**, não uma área à parte: reúne estratégias que
   funcionaram em dias difíceis, cartas escritas para esses dias e descobertas relacionadas.

## 3. Ideias que diferenciam o Palimpsesto de um diário comum

- **Camadas.** Respostas e anotações reescritas guardam a versão anterior como camada
  (riscada, em itálico, com data). Descobertas registram *como e por que* a percepção mudou.
  É o conceito de palimpsesto aplicado ao autoconhecimento: você se reescreve sem se apagar.
- **Reencontro.** A tela inicial oferece um texto seu de mais de 30 dias (preferindo
  "aniversários") com a pergunta "isso ainda é verdade?" — convite, não cobrança.
- **Do vivido à descoberta.** Uma experiência pode virar descoberta ("transformar o aprendizado
  em descoberta"), que nasce como hipótese e pode se consolidar, com as experiências que a
  sustentam vinculadas.
- **Padrões → hipóteses do usuário.** Associações encontradas pelo sistema ficam visualmente
  separadas dos dados do usuário e só viram "descobertas" se o usuário quiser, com suas palavras.
- **Situações que lembram você de você.** Antes de uma viagem, o app mostra *suas* necessidades,
  *suas* estratégias com histórico de eficácia naquele contexto e *suas* experiências anteriores —
  nunca conselhos genéricos — e explica por que cada item apareceu (fixado, marcador, palavras).
- **Cartas lacradas** até uma data ou ligadas a uma situação.

## 4. Análise de padrões (como funciona)

Arquivos: `src/domain/analytics.ts`, `valence.ts`, `insights.ts`, `sleep.ts` e `stats.ts`.

- A valência é **ordinal**. Distribuições, contagens e proporções são a base. Desde a 1.5 há
  também um **índice** (média com peso igual por data), sempre rotulado como aproximação
  descritiva e acompanhado das contagens.
- Para cada marcador com pelo menos 5 registros com e 5 sem, compara os dois grupos:
  - valência, energia e indicadores: **delta de Cliff**, exigindo |δ| ≥ 0,3, e **Mann-Whitney**;
  - emoções: diferença de proporções ≥ 25 pontos e **Fisher exato**.
- Desde a 1.11, nada é destacado só por passar de um limite fixo: além do tamanho mínimo,
  a diferença precisa ser **improvável por acaso** (p < 0,05; permutação entre datas para
  índices, Fisher para proporções), com **Benjamini-Hochberg** quando muitas comparações são
  feitas juntas. Quando não passa, o app diz "sem diferença clara" e por quê (ver §17).
- Exige ao menos 20 registros no período; abaixo disso, explica que ainda não há dados suficientes.
- Cada associação mostra os números (n com/sem, proporções) e a frase "associação, não causa".

## 5. Estrutura do código

```
src/
  domain/        regras puras, sem React: esquema (zod), escalas, conteúdo inicial,
                 análises, testes estatísticos (stats.ts), reunião de situações, utilidades
  data/          persistência: Store, adaptadores, migrações, validação/integridade,
                 backup (exportação/inspeção), mesclagem, CSV, criptografia
  theme/         cores, contraste, temas predefinidos, derivação de tokens
  platform/      ponte com o Android (arquivos, compartilhamento, biometria, ciclo de vida)
  app/           integração React: store, roteador (hash, com pilha para o "voltar"),
                 sobreposições, avisos, aplicação do tema
  ui/            componentes visuais e seletores (escalas, emoções, marcadores), autosave
  features/      telas: today, journal, map, guide, care, trajectory (um módulo por
                 categoria em trajectory/categories/), settings, onboarding
  report/        relatório em PDF (carregado sob demanda)
  dev/           dados de exemplo (só em desenvolvimento)
android/         projeto Android (Capacitor) + plugin nativo PalimpsestoSecurity
tests/           testes unitários e de integração (Vitest)
e2e/             testes de interface e capturas (Playwright)
scripts/         geração de ícones
```

Regras da camada de dados:
- Toda gravação passa pelo esquema (`Store.upsert` valida; inválido lança erro e não altera nada).
- Exclusões aplicam **cascata** explícita (`removeWithCascade`), ex.: excluir um item do
  repertório remove seus usos e o desfixa das situações.
- Editores usam **salvamento automático** (`useAutosave`): nada se perde ao voltar, e nada é
  criado enquanto o rascunho está vazio.

## 6. Testes

`npm run check` executa tipos, lint (oxlint) e os testes unitários (226 na versão 1.16). A
mesma verificação roda no GitHub Actions a cada envio (`.github/workflows/ci.yml`). Os
testes unitários cobrem:
- persistência, reinício, falha de escrita e nova tentativa, recuperação de arquivo corrompido,
  cascatas, desfazer (inclusive com alterações no meio), cópias de segurança, apagar tudo;
- exportação/importação completa (igualdade profunda), backups cifrados, senha errada,
  adulteração, JSON truncado, arquivos alheios, versões mais novas, erros de esquema, campos
  desconhecidos, reparo de referências, mesclagem com dois planos de segurança;
- cadeia de migrações; mesclagem com as três estratégias e idempotência;
- CSV (rótulos personalizados, escape, fórmulas);
- estatística: testes de referência (Fisher, Mann-Whitney, Benjamini-Hochberg, permutação),
  **simulações com dados aleatórios** (nenhum destaque deve aparecer além de ~5–10% das
  vezes) e efeitos reais que continuam detectados;
- contraste de todos os temas (texto principal, secundário e discreto sobre fundos e cartões).

Testes de interface (`e2e/*.mjs`, com o servidor de desenvolvimento em 5179): fluxos gerais,
melhorias, gráfico em linha, widgets, estatísticas, acompanhamento, 1.9, consultas e lembretes,
e Situações/Cartas/Descobertas/Repertório/cópias, seleção visível (`selection.mjs`), 1.13 (`v113.mjs`) e 1.14 (`v114.mjs`). Nativos: `WidgetRenderTest` (12 testes, emulador). `style-snapshot.mjs` compara medidas do
estilo minimalista com `e2e/style-minimal-baseline.json`.

---

## 7. Versão 1.1 — decisões das melhorias

### Tempo: "aconteceu" × "escrito"
- `at` = quando aconteceu (`occurred_at`), em **hora local flutuante** (sem fuso), para que
  nenhuma conversão desloque um registro de dia. `createdAt`/`updatedAt` = quando foi
  escrito/alterado. Tudo o que é estatística, calendário, filtro, busca e relatório usa `at`.
- `timePrecision` (exato, período do dia, sem horário) permite registrar algo de semanas
  atrás sem inventar um horário. Registros "sem horário" ficam fora das análises por período.
- **"Quando aconteceu?"** aparece no topo de cada registro (Agora · Hoje · Ontem · Outra data
  + Madrugada/Manhã/Tarde/Noite/Horário exato/Não sei). No calendário, "Registrar neste dia".
  Registros retroativos mostram "Escrito em…", e há um filtro "só retroativos".
- O esquema foi para a versão 2, com migração testada, cópia do arquivo original e cópia de
  segurança restaurável.

### Atividades = itens do repertório
Em vez de criar um terceiro vocabulário (além de marcadores e repertório), atividades são
itens do Repertório com um novo tipo, `activity`. No registro de humor, "O que você fez?"
lista atividades, recursos e estratégias; sugestões (Ler, Caminhar, Ficar só…) só viram
itens quando escolhidas. Assim, a mesma "Caminhada" aparece no Diário, no Repertório (com
seus usos avaliados), nas Situações e na Trajetória, sem duplicação.
Marcadores continuam como **contexto** (circunstâncias: "dormi mal", "trabalho").

### Acontecimentos (linha do tempo) × experiências × situações
- **Experiência**: um episódio refletido (o que houve, o que ajudou, o que aprendeu).
- **Acontecimento**: um marco datado, que pode durar um período (viagem, mudança de trabalho,
  começo de um projeto). Serve de contexto: aparece na linha do tempo do Diário, no
  calendário e na Trajetória com os registros feitos durante ele — sem sugerir causa.
- **Situação**: preparação para algo (futuro ou recorrente), no Guia.

### Filtros e busca
- Um único modelo de filtros (`src/domain/filters.ts`) serve Diário, Trajetória e relatório:
  categorias diferentes se combinam com **E**; opções da mesma categoria com **OU** (emoções
  podem exigir "todas juntas"). O Diário e a Trajetória compartilham os filtros; cada um tem
  seu período (o Diário mostra tudo por padrão, a Trajetória começa em 30 dias).
- Busca geral (`src/domain/search.ts`) em todos os módulos, sem acentos e sem maiúsculas,
  com tipos e período; cartas lacradas não revelam conteúdo.

### Trajetória
Visão geral enxuta (período, filtros, distribuição da valência por registro **ou por
data**, observações) e nove categorias que se abrem sob demanda — e podem ser ocultadas:
dias e horários, emoções, energia, atividades e estratégias, evolução e comparação (inclusive
dois intervalos escolhidos), linha do tempo, padrões por contexto, calendário e regularidade.

Critérios (`src/domain/insights.ts`):
- **Dias da semana**: por padrão cada **data** pesa o mesmo (proporção calculada em cada data
  e depois combinada); a contagem por registro também está disponível. Só se aponta um dia
  quando há pelo menos 4 dias da semana com 3 datas ou mais e uma diferença ≥ 10 pontos
  percentuais para o segundo colocado. O texto informa registros, datas e a unidade usada.
- **Atividades**: compara a proporção de registros agradáveis com e sem a atividade; exige
  5 registros em cada grupo para destacar. A "mudança percebida" compara cada registro com o
  anterior do mesmo dia.
- **Estratégias**: agrupadas pela avaliação mais frequente; em empate, vale a mais cautelosa.
- Ausência de registro nunca é tratada como neutra; regularidade é apenas descritiva.
- **"O que seus registros mostram"**: observações só aparecem com dados suficientes, sempre
  com a base numérica; podem ser ocultadas ou transformadas em hipótese (descoberta). Nada é
  notificado nem cobrado.

### Estilos visuais e símbolos
- Estilo (minimalista/orgânico), paleta e família de símbolos são **três preferências
  independentes**, combináveis livremente (inclusive com paletas personalizadas).
- O Editorial orgânico vive em `src/styles/organic.css`, inteiramente sob
  `:root[data-style='organic']`, e usa tokens derivados da paleta: quatro matizes pastel
  (texto ≥ 7:1, secundário ≥ 4,5:1) e uma variante dos tons do humor (≥ 3:1 sobre os matizes).
  O minimalista não recebeu nenhuma regra nova.
- **Regressão do minimalista**: `e2e/style-snapshot.mjs` mede estilos computados de 36
  componentes (805 propriedades) e compara com a versão anterior; a única diferença
  remanescente é largura causada por conteúdo diferente.
- Seis famílias de símbolos (`src/ui/symbols.tsx`), desenhadas em SVG numa grade 24×24:
  Elementos da natureza (padrão), Clássico minimalista, Traço delicado, Fases da lua, Clima e
  atmosfera e Emojis. O nível intermediário é neutro em todas (rosto com boca reta, meia-lua,
  céu nublado, broto). Valores internos não mudam.

### Testes adicionados
- Unitários (82 no total): migração 1→2 (conversão de hora, cópias, idempotência), hora local
  estrita, registros retroativos e na mesma data, filtros combinados, busca, dias da semana
  com peso por data, critérios de suficiência, pares de emoções, atividades, estratégias,
  regularidade, observações ocultáveis, contraste dos matizes, PDF com todas as seções.
- Interface (`e2e/flows.mjs` + `e2e/flows2.mjs`): retroativo (ontem/tarde), outra data com
  horário exato, vários na mesma data, edição de registro antigo preservando `createdAt`,
  registro pelo calendário, acontecimento retroativo na Trajetória, filtros, busca, estilo
  orgânico + paleta persistentes, símbolos persistentes sem alterar registros, paleta
  personalizada nos dois estilos, observações ocultáveis, categorias personalizáveis,
  importação de backup do esquema 1 pela interface.

---

## 8. Widgets da tela inicial (versão 1.2)

### Escolha técnica
Widgets do Android são desenhados pelo launcher a partir de `RemoteViews` (um conjunto
restrito de views); não podem executar o WebView nem o React do app. Por isso o app **não
desenha** os widgets: ele entrega ao código nativo a *aparência* atual e o nativo monta os
`RemoteViews`, mesmo com o app fechado. Alternativas consideradas:

| Alternativa | Por que não |
|---|---|
| Jetpack Glance (Compose) | Exigiria Kotlin + Compose só para dois widgets simples e novas dependências. `RemoteViews` clássico funciona desde o Android 7 (minSdk 24) sem acrescentar bibliotecas. |
| Redesenhar cada widget inteiro como imagem | Quebra acessibilidade (texto), tamanhos adaptáveis e consome memória em widgets grandes. |
| Reimplementar os símbolos em código nativo | Duplicaria os seis desenhos (risco de divergência). Em vez disso, os símbolos **são rasterizados pelo próprio app** a partir do mesmo código SVG. |

### Fluxo
1. **Aparência → nativo.** Ao abrir o app e sempre que mudar tema, estilo, símbolos ou nomes
   da escala (`widgetAppearanceKey`), o app gera (`src/platform/widgets.ts`) uma carga com cores
   derivadas dos tokens (já com contraste garantido), o estilo, os nomes e os ícones em PNG
   128×128 — 5 níveis + 2 atalhos —, para a variante clara **e** a escura. Mudanças sem efeito
   visual (tamanho do texto, etc.) não reenviam nada.
2. **Gravação segura.** O plugin `PalimpsestoWidgets` grava os PNGs com nomes novos e troca o
   `config.json` por último, de forma atômica; depois apaga os arquivos antigos e pede aos
   dois providers que se redesenhem. Nenhum dado pessoal passa por aqui.
3. **Desenho.** `WidgetRenderer` escolhe a variante (fixa, ou a do modo noturno do sistema),
   pinta o fundo (forma de cantos arredondados tingida com a cor da superfície; contorno fino
   no minimalista; cantos assimétricos e uma forma abstrata discreta no orgânico) e coloca os
   ícones. Os ícones têm tamanho limitado e ficam centralizados em qualquer redimensionamento;
   nomes aparecem quando a altura permite. Se o app nunca sincronizou (ou o arquivo estiver
   corrompido), usa o conjunto padrão empacotado em `assets/widget-defaults`.
4. **Toque → app.** Cada área tem um `PendingIntent` imutável para `MainActivity` com um URI
   `palimpsesto://widget/mood/<-2…2>`, `mood/new`, `experience` ou `event`. O valor enviado é o
   **valor interno** da valência: trocar símbolos ou nomes nunca muda o que é registrado.
   O plugin entrega a ação ao app (evento retido, para o caso de o app ainda estar abrindo) e
   a limpa da intent, para que nada se repita ao reabrir ou restaurar a atividade.
5. **No app** (`src/app/widgetActions.ts`): a ação é validada (qualquer outra é ignorada) e só
   executada com o app desbloqueado. `mood/N` abre a tela inicial com o registro de humor já com
   a valência escolhida e o botão Salvar ativo; os atalhos abrem as telas de criação.

### Consumo e compatibilidade
- Sem serviços em segundo plano, sem alarmes, sem permissões novas. O Android atualiza o widget
  a cada 30 min (`updatePeriodMillis`) apenas para acompanhar o modo escuro do sistema; fora
  isso, só quando o app envia uma nova aparência ou o widget é redimensionado.
- Receivers não exportados. Tamanhos: `minResize`/`maxResize` + `targetCell` (Android 12+).
- **Limite conhecido:** o Android não avisa widgets sobre a troca claro/escuro do sistema.
  Com a aparência em "Do sistema", o widget acompanha a troca na próxima atualização (até 30
  min) ou quando o app é aberto. Temas personalizados têm aparência fixa.
- Os nomes das categorias aparecem no widget de humor quando ele é alto o bastante; se isso for
  indesejado, basta usar a altura de 1 célula (só símbolos).

### Testes
- `tests/widgets.test.ts` (13): rotas das ações e validação, SVGs sem variáveis CSS nas 5 famílias,
  famílias distintas, variantes claro/escuro, tema personalizado, estilo orgânico, nomes
  personalizados, contraste em todos os temas, chave de aparência.
- `e2e/widgets.mjs`: PNGs válidos nas 6 famílias (inclusive emojis), atualização ao trocar
  símbolos/tema/estilo/nomes, nada reenviado sem mudança visual, toque abrindo o registro
  com a valência correta e salvando, atalhos, ação inválida ignorada, abertura a frio sem
  repetir, e PIN (nada abre antes do desbloqueio).
- `WidgetRenderTest` (Android, 7 testes, em emulador): infla os `RemoteViews` reais em
  tamanho de widget, confere cinco ícones, textos, descrições de acessibilidade, cliques,
  fundo/contorno/forma por estilo, variante pelo modo noturno, redimensionamentos, ida e volta
  das ações pelos URIs e recuperação de configuração corrompida (que revelou e corrigiu um
  defeito de fallback).

---

## 9. Versão 1.3 — widgets redesenhados e gráfico em linha

### Widgets: novo desenho
A primeira versão tinha só ícones soltos sobre um retângulo. O redesenho segue a linguagem do app:

- **Humor:** cada nível ganha um *poço* circular tingido com a **cor daquele nível** (mistura de
  12% da cor sobre a superfície) com um anel suave; o símbolo da família escolhida fica no centro,
  em até 52 dp, centralizado em qualquer redimensionamento. Com 2+ linhas de altura aparece o
  título **"Como você está?" em fonte serifada** (desenhado pelo app com a própria fonte do
  tema, já que `RemoteViews` não carrega fontes do app em todos os launchers) e, a partir de ~3
  linhas, os nomes dos níveis.
- **Atalhos:** três *tiles* pastel com ícone e rótulo em negrito; no minimalista, um único tom
  discreto; no orgânico, matizes diferentes e cantos assimétricos (cada tile com o seu).
- **Minimalista:** cartão na cor da superfície, fio fino do tema, cantos conforme o tema.
  **Orgânico:** bloco pastel de cantos assimétricos, duas formas abstratas pequenas e círculos
  brancos no lugar dos poços tingidos.
- **Toque:** ripple discreto visível em fundo claro e escuro.
- A carga enviada ao nativo agora inclui `moodColors` (cor de cada nível), `tints` (quatro
  matizes pastel) e `title`. Uma configuração gravada pela 1.2 (sem esses campos) é descartada
  e o widget volta ao visual padrão empacotado até o app ser aberto uma vez.
- **Pré-visualizações do seletor** vêm do render real do código nativo (`WidgetRenderTest`),
  não de uma maquete.

### Gráfico em linha das oscilações
Onde: **Trajetória → Valência → "Linha do tempo"** (versão compacta) e **Trajetória →
Oscilações** (completa, com período, filtros, unidade, resumo e tabela). Também no relatório
em PDF (seção "Oscilações de humor e energia").

Decisões (`src/domain/series.ts`, `src/features/trajectory/LineChart.tsx`):
- **Eixo único de 5 níveis.** Humor (valência + 3) e energia compartilham as mesmas 5 posições;
  os **símbolos da família escolhida** rotulam o lado esquerdo (humor) e ícones de energia o
  direito. Não há dois eixos com escalas diferentes. Se só uma série está ligada, o eixo
  usa os ícones dela.
- **Distinção sem depender de cor:** humor = linha contínua com marcadores circulares
  preenchidos com a cor de cada nível; energia = linha tracejada com marcadores quadrados.
- **Lacunas:** mais de 3 dias sem registro interrompem a linha (ausência ≠ neutro).
- **Unidades:** *cada registro* (um ponto por registro, no horário em que aconteceu — registros
  retroativos aparecem na data certa; "sem horário" fica ao meio-dia) ou *resumo por data*, em
  que o ponto é a **mediana** da data (a categoria do meio; em número par, a inferior). Não há
  médias, porque a escala é ordinal e uma média de −2 e +2 ("0") seria uma categoria que a
  pessoa não registrou.
- **Interação e acessibilidade:** toque/ponteiro e setas do teclado selecionam o ponto; o
  detalhe mostra os nomes atuais da escala e abre o registro; a mesma informação existe como
  tabela. Legenda sempre visível; rótulos no gráfico em texto de contraste ≥ 4,5:1.
- **Descritivo:** o resumo conta quantas vezes a linha subiu, desceu ou ficou igual entre pontos
  consecutivos (sem atravessar lacunas) e avisa quando há poucos pontos; não interpreta.

### Testes
- `tests/series.test.ts` (10): pontos por registro, data em que aconteceu (retroativo), mediana
  ordinal, lacunas (inclusive o limite exato de 3 dias), energia ausente, variações, marcas do
  eixo. `tests/widgets.test.ts` (14): + cores por nível e legibilidade do símbolo sobre o poço
  tingido em todos os temas e estilos.
- `e2e/linechart.mjs`: estado vazio; linhas de humor e energia, legenda e eixos com símbolos;
  marcadores com a cor dos níveis; lacunas = trechos esperados; seleção por toque (abre o
  registro) e por teclado; ligar/desligar séries; resumo por data; tabela; registro retroativo
  na data certa; alternância na visão geral; filtros compartilhados.
- `WidgetRenderTest` (Android, 8 testes, rodados em emulador) cobre o novo desenho: poços, anéis,
  título, forma orgânica só na linha do título, tiles, nomes com altura uniforme e
  redimensionamentos; e gera as pré-visualizações do seletor em 3x a partir do render real.
  Durante essa validação apareceram dois problemas que foram corrigidos: formas decorativas que
  invadiam os poços no orgânico e poços de tamanhos desiguais quando os nomes ocupavam uma ou
  duas linhas.

## 10. Versão 1.4 — símbolos da natureza redesenhados, widgets sem texto e refinamentos

### "Elementos da natureza", novo desenho
Os cinco símbolos foram redesenhados como uma única planta que cresce, com a mesma terra e a
mesma base de caule em todos os níveis (`src/ui/symbols.tsx`):
**planta murcha** (caule arqueado, folhas pendendo) → **broto inclinado** → **broto reto com
duas folhinhas** (neutro, simétrico) → **planta jovem** → **planta em flor**. As folhas são
sólidas e têm uma borda mais cheia que a outra (função `leaf()`), o caule é mais fino (1,5) e
nada depende de transparências baixas, que ficavam "lavadas" em tamanhos pequenos. A forma muda
de nível a nível — não só a cor. Como os widgets rasterizam os mesmos SVGs, eles também mudam.

### Widgets sem texto
O título "Como você está?" e os nomes dos níveis saíram do widget de humor, e os rótulos saíram
do widget de atalhos: só símbolos e ícones, em qualquer tamanho. Os nomes continuam em
`contentDescription` (leitores de tela). A carga não tem mais `title`; uma configuração antiga
que ainda o traga é simplesmente ignorada. Os layouts não têm mais `TextView`.
`WidgetRenderTest` verifica que **nenhum texto visível** aparece em nenhum tamanho.

### Refinamentos
- **Desfazer exclusões:** toda exclusão (registro, experiência, acontecimento, item do
  repertório, situação, carta, descoberta, ficha, pergunta, resposta, anotação, emoção) mostra
  "Desfazer" por 6 s. `Store.removeUndoable()` devolve o estado anterior exatamente (inclusive
  as referências limpas pela cascata) se nada mudou desde então; se houve outras alterações,
  só recoloca o que foi removido, sem apagar o que veio depois. A confirmação continua.
- **Hoje → Últimos 7 dias:** uma faixa com o símbolo de cada data (mediana ordinal dos
  registros dela). Dias sem registro ficam vazios — não há contagem de sequência nem meta.
  Tocar abre o Diário filtrado naquela data.
- **"Salvar" sempre visível** no registro de humor (rodapé fixo da folha).
- **Bordas da tela (Android 15+):** o app passou a usar as variáveis `--safe-area-inset-*`
  injetadas pelo Capacitor (com `env()` como reserva), para o conteúdo não ficar sob a barra
  de status ou de navegação no modo de tela cheia.
- **Sem clarão branco no modo escuro:** fundo da janela, abertura e WebView seguem o modo do
  sistema (`values-night/colors.xml`, `MainActivity`) até o tema do app carregar.
- Símbolos um pouco maiores nas listas do Diário e do Hoje.

### Testes
`tests/store.test.ts` (+2: desfazer com cascata; desfazer depois de outras alterações),
`tests/widgets.test.ts` (carga sem título), `e2e/widgets.mjs` (carga sem título),
`WidgetRenderTest` (sem texto em nenhum tamanho); regressão do estilo minimalista: só mudaram
alturas e larguras de conteúdo (a faixa nova e os símbolos maiores).

## 11. Versão 1.5 — auditoria das estatísticas, novos símbolos da natureza e índices

### Diagnóstico (antes das mudanças)
- **Mantido:** gráfico em linha (Oscilações) com 5 níveis, seleção de pontos, períodos 7 dias…tudo
  e personalizado, símbolos no eixo e lacunas que não contam como neutro; distribuição dos níveis
  por dia da semana com peso igual por data e amostra mínima; calendário com toque no dia
  listando todos os registros; contagem de registros e de datas em todas as telas.
- **Aprimorado:** símbolos "natureza" (novo desenho e cores próprias); calendário (de uma bolinha
  por registro para **um símbolo por data**); resumo por data do gráfico e da faixa "Últimos 7
  dias" (mesma regra do calendário); detalhe do gráfico (lista todos os registros de uma data);
  distribuição (total e toque num nível → Diário filtrado); comparação de intervalos (índice,
  diferença em pontos, veredito, atalhos de semana e mês); "Meses mais estáveis" (substituído
  pelo indicador de estabilidade, para não haver duas noções de estabilidade).
- **Implementado:** índice médio por dia da semana; indicador de estabilidade; autoria em Sobre.
- **Não implementado, de propósito:** sequências ("dias seguidos"), conquistas e metas — o
  Palimpsesto não tem obrigações nem gamificação.

### Regras de cálculo (`src/domain/valence.ts`)
- **Resultado do dia** (`dayResult`): média dos valores da data arredondada ao inteiro mais
  próximo; no empate (x,5), para longe do zero. (−1,+1)→0; (−2,+1)→−1; (−2,−1)→−2; (+1,+2)→+2.
  Usado no calendário, na faixa de 7 dias e no "resumo por data" do gráfico (energia: mesma regra
  em torno de 3). Substitui a mediana inferior usada até a 1.4, para que a mesma data nunca
  apareça com símbolos diferentes em telas diferentes. Os registros não são alterados.
- **Índice de valência** (`valenceIndex`): média de cada data, depois média das datas (peso igual
  por data). Sempre exibido com registros e datas. A escala é ordinal: o índice é descritivo e
  aproximado, nunca uma medida clínica. Sem registros, o índice é vazio (não zero).
- **Por dia da semana** (`weekdayIndex`): índice de cada dia da semana; um dia só entra no "mais
  alto/mais baixo" com ≥ 3 datas; o destaque exige ≥ 3 dias elegíveis e diferença ≥ 0,25 ponto.
- **Comparação** (`compareIndex`): B − A em pontos; "sem mudança relevante" abaixo de 0,25;
  "insuficiente" se algum lado tiver < 5 registros ou < 3 datas. Semanas, meses ou datas livres,
  quaisquer duas (não só atual × anterior).
- **Estabilidade** (`stability`): 100 × (1 − desvio-padrão populacional ÷ 2), limitada a 0–100;
  exige ≥ 5 registros em ≥ 3 datas. A interface diz explicitamente que **estabilidade não é
  bem-estar** (só avaliações negativas = muito estável).

### Símbolos "Elementos da natureza"
Planta murcha (terracota) → debilitada (ocre) → broto (verde acinzentado) → planta com botão
(verde) → planta florida com flor amarela e centro castanho. Como os emojis, a família tem cores
próprias (`NATURE_COLORS`) e não usa as cores do tema; as outras famílias continuam iguais.
Aparecem em todos os lugares que usam `MoodSymbol`/`ValenceMark` (registro, Hoje, Diário,
calendário, gráficos, estatísticas) e nos widgets, que rasterizam o mesmo SVG. No widget, com essa família,
os poços são tingidos com as cores das plantas (`NATURE_LEVEL_COLORS`), e não com as do tema.

### Testes
`tests/valence.test.ts` (18): exemplos do resultado do dia, empates, ponto flutuante, peso por
data, dia da semana (elegibilidade, amostra pequena, dias próximos), comparação (alta, baixa, sem
mudança, insuficiente, período vazio), semanas/meses, estabilidade (sem variação positiva e
negativa = 100, máxima = 0, intermediária, amostra pequena) e formatação.
`e2e/stats.mjs`: estado vazio, calendário com um símbolo e contagem, registros do dia com
horário, atualização ao editar e ao excluir, distribuição clicável, índice por dia da semana,
comparação de meses e semanas (com período vazio), estabilidade e Sobre.

## 12. Versão 1.6 — acompanhamento clínico baseado em evidências

Fundamentação e fontes em [PESQUISA.md](PESQUISA.md). Princípios mantidos: local, sem
lembretes, sem diagnóstico, sem causalidade.

- **Questionários** (`src/domain/assessments.ts`, `src/features/care/Care.tsx`): PHQ-9 e GAD-7,
  coleção `assessments`. Só salva completo; pontuação, faixa, mudança relevante (PHQ-9 ≥ 5,
  GAD-7 ≥ 4), histórico com gráfico e faixas. Item 9 do PHQ-9 > 0 → `SafetyNotice` (CVV 188,
  SAMU 192, plano de segurança).
- **Plano de segurança** (Stanley & Brown): coleção `safetyPlans` (no máximo um), 6 passos +
  razões para viver; números de emergência fixos; atalho também em Ajustes → Sobre.
- **Pauta da consulta**: coleção `agenda` (assunto, para quem, conversado em, o que foi
  combinado). Itens marcados hoje continuam à vista para anotar o combinado.
- **Resumo para a consulta**: `buildReport` com `CONSULT_SECTIONS` e título próprio; período
  "desde a última consulta" (último `doneAt` da pauta), 30 ou 90 dias. Novas seções do PDF:
  `agenda`, `assessments` (logo após o resumo) e `sleep`; RMSSD na seção de valência.
- **Sono**: `MoodEntry.sleepHours` (opcional; preferência `trackSleepHours`), categoria "Sono"
  na Trajetória (`src/domain/sleep.ts`): uma noite por data (o valor mais recente), mediana,
  desvio-padrão entre noites (≥ 5 noites), noites < 6 h, índice de humor após < 6 h × ≥ 7 h
  (≥ 3 datas em cada grupo). Coluna `horas_de_sono` no CSV.
- **Instabilidade (RMSSD)** (`instability` em `valence.ts`): raiz da média dos quadrados das
  diferenças entre registros consecutivos; pares com mais de 3 dias de distância não entram;
  mínimo de 5 pares; mostrada junto à estabilidade, que continua sendo a do desvio-padrão.
- **Medicação**: categoria `medicacao` nos acontecimentos, com orientação no formulário.
- **Esquema**: tudo opcional e com padrão — o esquema continua 2, sem migração (ver
  BACKUP_FORMAT.md). Coleções novas entram automaticamente em backup, mesclagem, validação,
  "Desfazer" e contagens.

### Testes
`tests/care.test.ts` (14): itens e faixas, limites das faixas, completude, item 9, mudança
relevante, histórico, esquema (respostas fora de 0–3 recusadas; dados antigos válidos), sono
(uma noite por data, mediana, variação, comparação, amostra pequena), RMSSD (0, máximo,
ordem importa, lacunas). `e2e/care.mjs`: pauta (adicionar, conversado, combinado, desfazer),
GAD-7, PHQ-9 com aviso de segurança, histórico e mudança, plano de segurança, horas de sono
(ajuste, registro, Trajetória), medicação, RMSSD na Evolução e o PDF da consulta (download e
cabeçalho `%PDF`).

## 13. Versão 1.7 — sono uma vez por noite (esquema 3)

**Problema:** a qualidade do sono era um indicador do registro de humor (e as horas, um campo
dele). Com vários registros no dia, a mesma noite podia ser informada — e contada — várias
vezes, inclusive com valores diferentes.

**Solução:** o sono virou uma entidade própria, `sleepLogs`, com **uma noite por data**
(`date` = manhã em que a noite terminou). O registro de humor mostra e edita a noite da sua
data ("Sono · noite de 25 para 26"), sem criar outra; a tela Hoje tem "Como foi a noite?";
`store.setSleep(date, patch)` cria ou atualiza a noite daquela data e a remove se ficar vazia;
`repairIntegrity` unifica noites repetidas na mesma data (importação/mesclagem). Migração
2 → 3 em `src/data/migrations.ts` (ver BACKUP_FORMAT.md).

**Três medidas, como no Diário de Sono Consensual (Carney et al., 2012, *Sleep*):**
- **Duração** em horas, com a referência geral de 7–9 h para adultos (Hirshkowitz et al.,
  2015, National Sleep Foundation) — referência, não julgamento.
- **Qualidade** 1–5 com descrição de cada nível ancorada no quanto descansou
  (`SLEEP_QUALITY` em `scales.ts`). As descrições **não usam horas**: duração e qualidade são
  medidas diferentes (dá para dormir 8 h fragmentadas e acordar exausto).
- **Dificuldades**: demorar a pegar no sono, acordar durante a noite, acordar cedo demais — os
  três padrões de insônia que a psiquiatria pergunta (o PHQ-9 também tem um item de sono).

**Trajetória → Sono:** noites informadas, mediana de horas, variação entre noites, barras
noite a noite (com linha de 6 h), distribuição da qualidade e contagem das dificuldades (cada
noite conta uma vez), e duas comparações descritivas do índice de humor: após noites < 6 h ×
≥ 7 h e após noites ruins × boas (≥ 3 datas em cada grupo). CSV próprio ("Sono"), uma linha
por noite; seção "Sono" do PDF atualizada.

Testes: `tests/care.test.ts` (migração 2 → 3, noites repetidas unificadas, `setSleep` sem
duplicar e removendo quando vazio, vários registros no dia não multiplicam a noite, qualidade
e comparações); `e2e/care.mjs` ("Como foi a noite?" com as descrições, três registros de humor
no mesmo dia editando a mesma noite, Trajetória → Sono).

## 14. Versão 1.8 — consultas com data e lembrete, e medicamentos

Avaliação do pedido (o que entrou, o que mudou e por quê):

- **Data e alarme da consulta — entrou, com cuidado.** O app evitava notificações porque não
  quer cobrar nada; um lembrete *pedido por você, para uma consulta* é outra coisa. Fica
  desligado por padrão, é escolhido por consulta (30 min, 1 h, 2 h ou 1 dia antes) e usa
  notificação **local** (`@capacitor/local-notifications`, AlarmManager; sobrevive a
  reinícios). O texto é **neutro por padrão** ("Você tem um compromisso às 14:30"), porque a
  notificação pode aparecer na tela de bloqueio; mostrar "Consulta de psiquiatria" é opção.
  Não pedimos permissão de alarme exato (`SCHEDULE_EXACT_ALARM` removida do manifesto): o
  aviso pode chegar com alguns minutos de diferença — aceitável para uma consulta e uma
  permissão a menos. Ao marcar como realizada/cancelada ou excluir, o lembrete é cancelado;
  ao abrir o app, todos são reagendados (ex.: após importar um backup).
- **Campos certinhos — entraram, mas poucos.** Antes: "como estive desde a última consulta"
  (com um resumo automático do período: registros, índice, sono, PHQ-9/GAD-7, mudanças de
  medicação e acontecimentos), assuntos da pauta (filtrados por profissional), perguntas e
  pedidos (receita, atestado, exames, relatório). Depois: "o que foi observado ou dito" e
  "combinados até a próxima". Evitei um formulário longo: numa consulta curta, o que mais se
  perde são as perguntas e os pedidos.
- **Observações do terapeuta — entrou com outro nome.** "O que foi observado ou dito", nas
  suas palavras: são anotações suas, não um prontuário do profissional.
- **Histórico de remédios — entrou como módulo próprio**, no lugar de depender de
  "acontecimentos" de medicação: em uso (dose, frequência, desde quando, para quê, quem
  prescreveu), histórico de doses, observações datadas e anteriores (até quando e por que
  parou). O histórico de tentativas anteriores é das primeiras perguntas da psiquiatria.
  **Ficou de fora, de propósito:** banco de remédios, cálculo/validação de dose e lembrete de
  tomar (riscos de erro e de cobrança); "Parei de tomar" lembra que alguns precisam de redução
  gradual e que nada deve mudar sem orientação.

Implementação: coleções `appointments` e `medications` (esquema 3, com padrão — sem
migração); regras puras em `src/domain/care.ts`; lembretes em `src/platform/reminders.ts`;
telas em `src/features/care/Appointments.tsx` e `Medications.tsx`; atalho na tela Hoje para
consultas dos próximos 7 dias; PDF com "Para esta consulta" e "Medicamentos" (em uso e
mudanças no período); o resumo de uma consulta cobre desde a última consulta realizada do
mesmo tipo.

Testes: `tests/appointments.test.ts` (horário do lembrete com e sem horário, texto neutro,
próximas × anteriores, última realizada do mesmo tipo, pauta por profissional, id estável da
notificação, dose atual, em uso × anteriores, mudanças no período, esquema). `e2e/appointments.mjs`:
agendar (herdando o profissional), lembrete e texto neutro/explícito, preparo com resumo,
pauta filtrada, perguntas e pedidos, PDF da consulta, atalho na tela Hoje, marcar como
realizada cancelando o lembrete, anotações e pauta conversada, agendar a próxima,
medicamentos (novo, mudança de dose, observação, anterior com motivo).
Não testado em aparelho: a notificação tocando de fato (o emulador deste ambiente não roda
o WebView do app).

## 15. Versão 1.9 — avaliação das sugestões e o que entrou

Cada sugestão foi avaliada antes de entrar:

- **Calendário emocional sem filtros — aceito.** O período e os filtros da Trajetória não
  faziam sentido num calendário navegado mês a mês (e, pior, escondiam meses fora do período).
  A categoria agora não tem a barra e oferece cinco visões, todas com o "resultado do dia" e o
  índice com peso igual por data: **Mês**; **Ano dia a dia** (12 linhas × 31 dias, cada dia na
  cor do seu resultado); **Semanas**; **Estações** e **Anos** (`src/domain/calendar.ts`).
- **Estações "com base na localização" — adaptado.** Em vez de pedir localização (o app não
  usa nada do tipo), o usuário escolhe o hemisfério (padrão: Sul); as estações seguem as datas
  astronômicas aproximadas. A tela avisa que o padrão sazonal só é considerado quando se repete
  por **dois anos seguidos** (critério do DSM-5) e que, perto do equador, a luz do dia varia
  pouco — para observar e levar à consulta, não para concluir.
- **Assunto marcado não some — aceito.** Fica riscado, com "o que ficou acertado", na aba e
  na consulta. **Excluir** e **vincular dias** (tocar no dia abre os registros dele, útil na
  sessão para explicar o que houve) em cada assunto; ao marcar dentro de uma consulta, o assunto
  fica ligado a ela (`appointmentId`). Componente único: `AgendaItemRow`.
- **Intervalo entre sessões como período padrão — aceito no contexto certo.** No preparo da
  consulta, o resumo usa por padrão "desde a última consulta" e o início é editável; um botão
  leva esse período para a Trajetória. Na Trajetória há o atalho "Desde a última consulta",
  mas o padrão geral continua 30 dias (a Trajetória serve a outros usos).
- **Excluir consultas — corrigido.** Já existia, mas escondido em "Editar"; agora há um botão
  de excluir no topo da consulta (com "Desfazer"); os assuntos da pauta são mantidos.
- **Por que o sono foi ruim — aceito.** Além das dificuldades (agora com "pesadelos"), "o que
  pode ter atrapalhado": 13 fatores comuns na avaliação da insônia (preocupação, ansiedade,
  tristeza, dor, ambiente, telas, cafeína, álcool, horário, cochilo, obrigação, cuidar de
  alguém, remédio). A Trajetória → Sono mostra, por fator, em quantas noites apareceu e a
  proporção de noites ruins com e sem ele (≥ 3 noites de cada lado) — associação, não causa.
- **RPD nas experiências — aceito, integrado.** A experiência segue agora a lógica do Registro
  de Pensamentos (Beck): situação → emoções e intensidade (0–100) → **o que passou pela cabeça**
  e quanto acreditou → armadilhas de pensamento (12, em linguagem simples) → examinar
  (evidências a favor e contra, pensamento mais equilibrado, crença depois) → o que fez →
  intensidade depois. Tudo opcional; os campos de ação continuam. Nova categoria
  **Trajetória → Pensamentos**: armadilhas mais frequentes, queda mediana da crença e da
  intensidade, emoções associadas e os pensamentos equilibrados para reler.
- **Como lido com cada emoção — não existia; criado.** "Minhas emoções" (Guia → Repertório):
  para cada emoção, quando aparece (dias, períodos, níveis), o que vem junto (emoções,
  contextos, atividades), o que passou pela cabeça, o que você fez e como foi (estratégias e
  intensidade antes/depois) e um **guia pessoal** (o que ela sinaliza, o que ajuda, o que piora).
  Uma frase sobre a função de cada emoção nativa serve de ponto de partida (ideia comum à TCD
  e às terapias focadas em emoção). Ligado à Trajetória → Emoções, à categoria Pensamentos e à
  busca.

Incongruências e conexões corrigidas: aviso "sem lembretes" desatualizado; o tipo de
acontecimento "Medicação" agora aponta para o módulo de medicamentos; a linha do tempo da
Trajetória mostra mudanças de medicação e consultas realizadas; a situação "Dia difícil" liga
ao plano de segurança e às emoções; o PDF inclui o registro de pensamentos das experiências e
os dias vinculados aos assuntos; a busca encontra pensamentos e o guia das emoções; índice
rápido na aba Consultas.

Testes: `tests/v19.test.ts` (estações nos dois hemisférios e virada do ano, ano/semanas/anos,
fatores do sono com amostra mínima, esquema com padrões e limites) e `e2e/v19.mjs` (todas as
visões do calendário, pauta riscada com dia vinculado, consulta com período editável e exclusão,
atalho de período, fatores do sono, registro de pensamentos, categoria Pensamentos, perfil da
emoção com guia).

## 16. Versão 1.10 — exclusão, nomenclatura e visual dos gráficos

### Exclusão de consultas (bug)
**Causa:** no Android, a exclusão *esperava* o cancelamento do lembrete pelo plugin de
notificações antes de remover a consulta — e essa espera estava fora da proteção contra erros
(o carregamento do plugin podia lançar ou demorar sem fim). A caixa de confirmação fechava, mas
a remoção nunca acontecia. No navegador o plugin não existe, por isso os testes não pegavam.
**Correção:** a consulta é removida primeiro; o lembrete é cancelado em segundo plano. Todas as
chamadas ao plugin passam por `guarded()` (nunca lançam erro e desistem após 4 s).

Revisão das demais exclusões e edições: todas as telas com gravação automática interrompem a
gravação só depois da confirmação (exceto Situações, que a interrompia antes — se a pessoa
desistisse de excluir, as últimas edições se perdiam; agora grava o pendente antes de
perguntar). Também corrigidos: o nome do medicamento não podia ser apagado por inteiro para
redigitar; apagar a data da consulta no campo de edição gerava erro (a data é obrigatória);
datas vazias em observação/parada de medicamento.

### Nomenclatura
"Psicologia em 3 dias" usava o nome da área. Agora a consulta guarda "Com quem": Psiquiatra,
Psicóloga, Psicólogo ou Outro profissional (`professionalGender`, sem supor gênero — se não
informado, "Psicóloga(o)"). `whoLabel`, `whoWithArticle` e `apptTitle` (`domain/care.ts`) são
usados na tela inicial, nas listas, no título da consulta, na pauta ("Psiquiatra",
"Psicóloga", "Os dois"), na linha do tempo, no PDF e no lembrete ("Sessão com a psicóloga às
14:00", quando o texto não é o neutro).

### Gráficos e tabelas
- **Paleta dos gráficos** (Ajustes → Temas): "Do tema", "Vibrante", "Aurora", "Natureza" e
  "Mar e coral" (`theme/chartPalettes.ts`). Divergentes (quente → cinza → frio/verde), com as
  pontas diferentes também em claridade (daltonismo); contraste ≥ 3:1 com a superfície
  garantido em todos os temas, claro e escuro (teste). Vale para gráficos, calendário,
  símbolos coloridos, widgets e PDF.
- **Arco-resumo** da distribuição na Trajetória: semicírculo pelas proporções, total no centro
  e os cinco símbolos com a contagem (tocar abre os registros do nível).
- **Gráfico em linha:** faixas suaves de cada nível ao fundo; a linha do humor e a área abaixo
  dela mudam de cor conforme o nível (degradê vertical na escala); legenda correspondente.
- **Colunas empilhadas:** blocos encostados, coluna com cantos arredondados, grade tracejada.
- **Barras e índices:** barras mais grossas e arredondadas; trilho do índice com um leve
  degradê do desagradável ao agradável.
- **Tabelas:** estilo único (`.data-table`): cabeçalho discreto, linhas alternadas, números
  alinhados e ponto de cor do nível; mapa de calor com intensidade maior e número em destaque.

Testes: `tests/v110.test.ts` (rótulos de quem atende, título e lembrete; paletas em todos os
temas e modos); `e2e/appointments.mjs` ("Psicóloga em 2 dias" na tela inicial; excluir pela
tela da consulta some do banco, da aba Consultas e da tela inicial).

## 17. Versão 1.11 — correções da auditoria técnica

**Estatística (o mais importante).** A auditoria mostrou que, com dados totalmente
aleatórios, o app apontava "dia mais alto" em 100% dos casos, "subiu/desceu" em 45–76%,
"padrões por contexto" em 70–94%. Agora cada destaque precisa passar por um teste:

| Destaque | Teste | Aleatórios: antes → agora |
|---|---|---|
| Dia da semana mais alto/baixo (índice e proporção) | permutação da amplitude entre os dias (unidade: data) | 100% → ≤ 10% |
| Comparar períodos (subiu/desceu) | permutação da diferença de médias das datas | 45–76% → ≤ 8% |
| Padrões por contexto | Mann-Whitney / Fisher + Benjamini-Hochberg sobre TODAS as comparações | 70–94% → ≤ 10% |
| Atividades, fatores do sono, mudanças de emoções | Fisher + Benjamini-Hochberg | 34% → ≤ 10% |
| Sono curto × suficiente, ruim × bom | permutação entre datas | → ≤ 12% (dois testes) |
| "O que seus registros mostram" | os testes acima; pares de emoções corrigidos sobre todos os pares possíveis | 33% → ≤ 12% |

Decisões: os limites antigos (diferença mínima, datas mínimas) continuam — o teste é uma
exigência a mais, não uma troca. A unidade é a data, coerente com o "peso igual por data". As
permutações usam semente derivada dos dados, para o resultado não mudar entre uma visita e
outra. Quando a diferença existe mas não passa no teste, o app mostra o número e diz
"sem diferença clara: pode ser acaso com esta quantidade de dados"; nada é escondido. O
resultado do dia (regra do usuário) e o RMSSD foram mantidos, com suas limitações
documentadas na interface e no código.

**Dados.** A verificação de integridade une planos de segurança repetidos (a mesclagem de
dois aparelhos falhava) e limpa vínculos da pauta com consultas inexistentes; excluir uma
consulta desvincula a pauta; desfazer uma exclusão devolve também as referências limpas pela
cascata nos itens que não foram mexidos depois.

**Lembretes e privacidade.** As notificações agendadas são reconciliadas com as consultas
sempre que estas mudam (excluir, desfazer, importar, restaurar) e ao abrir; "Apagar tudo"
cancela tudo antes de recarregar. A pasta temporária de exportações é limpa ao abrir o app, ao
apagar tudo e ao sair das telas que geram PDF. A tela de privacidade explica que o PIN protege
a abertura, não cifra os arquivos.

**Acessibilidade.** Símbolos que acompanham um texto ficam ocultos para leitores de tela; o
calendário deixou de declarar uma grade incompleta; cartões suaves e matizes pastel garantem
4,5:1 também para o texto discreto. axe (WCAG 2 A/AA): 0 violações em 19 telas, claro e
escuro, nos dois estilos.

**Consolidação.** Categorias da Trajetória em módulos; oxlint (typescript-eslint não roda com
o TypeScript 7 usado aqui); CI; menos conversões `as any`; e2e para as áreas sem cobertura e
sem esperas fixas na navegação; telas pesadas sob demanda; dependências opcionais do jsPDF e
`react-dom/server` fora do pacote do app (os SVGs dos widgets foram conferidos idênticos).

**Pendente.** O texto em português dos itens do PHQ-9 e do GAD-7 não pôde ser conferido
contra a tradução oficial (sem acesso ao documento daqui). O app também não foi executado
num Android real nesta etapa.

## 18. Versão 1.12 — acabamento visual e seleção sempre visível

**Problema relatado:** em algumas opções dos ajustes não dava para saber o que estava
selecionado. Causa: o destaque era só a cor da borda, e o Editorial orgânico remove as bordas
dos cartões (`border: 0`) — a família de símbolos e a paleta escolhidas ficavam sem marca.

**Correção (uma regra para tudo):** opções em cartão usam a classe `.opt`, e o estado vem do
ARIA (`aria-checked`/`aria-pressed`). Selecionada = contorno firme feito com `box-shadow` (que
nenhum estilo remove; anel de 2 px no orgânico) + selo redondo com ✓ (`OptCheck`). Vale para
símbolos, estilo visual, paletas e galeria de temas. O controle segmentado passou a destacar
a opção escolhida com o preenchimento principal (o mesmo dos chips selecionados), e os
interruptores mostram um ✓ na bolinha quando ligados — o estado não depende só de cor e
posição. `e2e/selection.mjs` verifica isso nos dois estilos, claro e escuro (e falha se a
regra do orgânico for removida).

**Acabamento:** ícones em placas arredondadas tingidas pela cor de destaque do tema (ajustes,
atalhos, guia, consultas, trajetória; contraste ≥ 3:1 testado em todos os temas); símbolo do
humor sobre um disco tingido pela cor do nível nos registros; atalhos do Hoje alinhados;
emoções com ações compactas (ícones) e etiqueta "oculta" visível; etiquetas que não quebram
no meio da palavra (antes "Ati-vi-dad-e" no orgânico); fileira de atalhos de Consultas com
borda esmaecida indicando que rola; enfeite do cabeçalho orgânico sem os pontinhos que
pareciam aviso de notificação; texto repetido em "Dias e horários" quando os dois destaques
caem no mesmo motivo aparece uma vez só. axe: 0 violações em 15 telas, dois estilos, claro e
escuro.

## 19. Versão 1.13 — medicamentos lembrados como são, contexto, Mapa ampliado e o Guia no início

As cinco propostas foram tratadas juntas: o **contexto** do registro de humor (3) é o mesmo
vocabulário de marcadores do Guia, e é por ele que o Guia volta no início (5).

**1–2. Medicamentos (esquema 4).** `stopNote` (texto livre) complementa o motivo da interrupção,
editável depois em "Editar dados, interrupção e datas" e incluído no histórico, nas mudanças do
período e no PDF. Datas aceitam *dia exato*, *mês e ano*, *só o ano* ou *não me lembro*
(`FuzzyDate`: `AAAA-MM-DD | AAAA-MM | AAAA`, ou `null`); a dose aceita *não me lembro*
(`doseUnknown`); o fim distingue *ainda tomo* (não se aplica) de *parei, não sei quando*
(`endUnknown`); o motivo ganhou *Não me lembro*, diferente de não informado. Nada é completado:
trocar para uma precisão menor só corta o que foi digitado. Datas aproximadas comparam como
texto (a ordem alfabética é cronológica); mudanças sem data ficam fora dos resumos por período.
"Voltei a tomar" transforma o motivo e as observações da interrupção numa observação datada, em
vez de apagá-los. O PDF da consulta ganhou "Já tomou" (o que, quando, por que parou).

**3. Contexto do humor.** Avaliado o campo existente: os marcadores (`tags`) já eram "o que
estava acontecendo", já alimentavam a análise de padrões e são o vocabulário do Guia, das
situações, cartas e descobertas. Criar um campo paralelo duplicaria tudo isso; então o campo foi
**reaproveitado** e ficou visível: áreas da vida em um toque (`CONTEXT_AREAS`) + os marcadores
mais usados + "outro". A anotação existente virou "O que aconteceu?" (uma segunda caixa de texto
seria redundante). Registros antigos não mudam. Na Trajetória, "Contextos" mostra primeiro o
**resumo descritivo** (`contextSummary`: frequência, avaliações e emoções junto, por registro;
linha "sem contexto" para comparar; toque abre o Diário filtrado) e depois as associações que
passam nos testes. Nunca se afirma causa.

**4. Mapa.** Ver PESQUISA.md §9. Os ids das perguntas nativas são posicionais, então o conteúdo
novo só entra no fim de cada ficha; reformulações (`was`) e retiradas (`retired`) são aplicadas
uma vez (`reviseBuiltIns`, marcada em `preferences.seedRevision`) e só a perguntas sem resposta e
não editadas; retiradas ficam ocultas, não somem. Fichas novas usam `order` fracionário para
ficar no lugar certo. A pergunta do dia (`domain/daily.ts`) passou a revezar as fichas.

**5. "Para este momento" (`domain/support.ts`).** Disparo: o registro mais recente de hoje, nas
últimas 12 h, avaliado como intermediário ou pior. Fontes, todas do próprio usuário, cada uma
com o motivo e o link de origem: (a) itens do repertório — faz bem, estratégias, atividades —
ligados pelo marcador, pelo histórico de uso naquele contexto ou por palavras do contexto nas
circunstâncias descritas; (b) "O que me ajuda" de Minhas emoções, para as emoções do registro;
(c) situações preparadas, (d) descobertas e (e) cartas legíveis com o mesmo marcador; (f) o que a
pessoa fazia em registros agradáveis com o mesmo contexto (≥ 2 vezes, apresentado como
coincidência). Sem nada específico e com registro desagradável, (g) estratégias avaliadas como
eficazes em geral, dito assim. Não entram: itens que "desgastam", o que foi avaliado como "não
ajudou/piorou" naquele contexto, e o que "costuma piorar" cada emoção. No máximo 3 sugestões e 2
do mesmo tipo; "Dispensar" vale para aquele registro (neste aparelho); pode ser desligado em
Ajustes → Indicadores. O texto é sempre de possibilidade ("pode valer tentar — ou não").

**Não implementado (e por quê).** Sugestões a partir de palavras da anotação livre (muito
ruído); notificações com sugestões (o app só notifica consultas, por escolha de privacidade);
editar a ordem das perguntas do Mapa; aprendizado automático de quais sugestões são aceitas
(exigiria registrar comportamento de uso — fora do espírito do app).


### 1.13.1 — correções

- **Ano no medicamento:** o campo "Só o ano" não mostrava nada ao digitar (o valor só era
  repassado com 4 dígitos e o campo exibia o valor repassado). Agora o texto fica no campo; digitar
  sobre um ano completo (o sugerido) começa um ano novo com a tecla digitada.
- **Precisão da data:** trocar "Data exata" → "Mês e ano" → "Data exata" na edição não perde mais o
  dia (o campo lembra a data mais completa).
- **Horas de sono:** "7,5" digitado com vírgula virava 24 h (o campo numérico lia "75"); agora é um
  campo decimal que aceita vírgula ou ponto e arredonda para a meia hora ao sair.
- **Cor do tema:** "1a2b3c" sem "#" passa a valer.
- **Início:** os atalhos ficam numa fileira compacta logo abaixo de "Como você está agora?";
  as linhas de noite e consulta seguem o estilo orgânico.
- Os testes de interface digitam tecla por tecla nesses campos (com `fill()` o defeito do ano
  passava despercebido).

## 20. Versão 1.14 — pensamentos de morte e autolesão, gráfico explorável, consulta "Durante" e planta do dia

**Pensamentos de morte e autolesão (esquema 5, `hardThoughts`).** Avaliação: o app já tinha o
aviso do item 9 do PHQ-9 e o plano de segurança, mas nada para registrar esses pensamentos
quando aparecem e vê-los ao longo do tempo — o que a pessoa leva para a consulta. Decisões (ver
PESQUISA.md §11): tipos descritivos inspirados nas distinções da C-SSRS (não a escala: ela é
aplicada por profissionais treinados), duração opcional, contexto (os mesmos marcadores), o que
ajudou e anotação. **Sem pontuação, nível ou classificação** (NICE NG225 desaconselha prever risco
com escalas). O apoio (CVV 188, SAMU 192, plano) é o mesmo em qualquer registro; só quando a pessoa
diz que se machucou aparece a orientação prática sobre o ferimento. "O que ajudou" pode ir para
o passo 2 do plano de segurança. Histórico: datas por semana em 12 semanas (datas, não intensidade;
"semana sem registro pode ser só sem registro") e o humor do mesmo dia junto de cada registro.
Privacidade: fora da busca, das sugestões e dos widgets (e, até a 1.15, também do Diário e da Trajetória — ver §22); no PDF só por
escolha (desligado por padrão, inclusive no PDF da consulta). O PHQ-9 com item 9 leva ao registro.

**Gráfico em linha.** Eixo de datas novo (`axisTicks`): até 14 dias, todas as datas; até 62, uma
marquinha por dia e rótulos espaçados; mais, por mês. Arrastar o dedo na horizontal percorre os
pontos com a linha indicadora e o selo da data acima do gráfico (o deslize vertical continua
rolando a página); o detalhe mostra também os contextos.

**Consulta: "Durante".** Terceiro momento, aberto sozinho no dia da consulta: anotação rápida com
horário (vai para "O que foi observado" ou "Combinados"), pauta para riscar e acrescentar, o que
foi preparado (só leitura), o gráfico desde a última consulta (carregado sob demanda) e os
combinados anteriores; "Terminou" marca como realizada e passa para "Depois". O lembrete some
nessa aba.

**Planta do dia (widget).** `PlantWidgetProvider`: a planta do resultado de HOJE; sem registro, o
vaso (`pot`, mesma terra das plantas); estado de outro dia → vaso; PIN ativado → vaso e
"Palimpsesto". O app envia `setToday({date, level, label, hidden})` (gravado em `today.json`,
preservado nas trocas de aparência). Plantas sempre da família da natureza, qualquer que seja a
família escolhida. Os widgets existentes foram revistos em renderizações reais e mantidos.

**Defeito corrigido no caminho (roteador).** Depois de "nova → <id>" (o editor salva e troca o
endereço sem remontar), abrir "nova" de novo reaproveitava o editor anterior — e o que se digitava
alterava o registro anterior. Cada abertura agora tem chave própria (`useScreenKey`).


## 21. Versão 1.15 — acesso em momento difícil e auditoria das consultas

**Acesso ao registro de pensamentos de morte.** Em vez de um botão de alerta fixo (visível todo
dia e para quem olhar o celular), o atalho "Dia difícil" do início — logo abaixo de "Como você está
agora?" — e o botão do Guia abrem um painel (`HardMoment.tsx`): plano de segurança, o que já ajuda em
dias difíceis, registrar pensamentos de morte ou de se machucar, e o CVV. Depois de um registro
desagradável recente, uma linha discreta e dispensável oferece o mesmo painel.

**Auditoria das consultas (como paciente), com correções:**
- *Combinados da sessão errada:* se a última sessão não fora marcada como realizada, a seguinte mostrava
  os combinados de duas sessões atrás. `lastDone` passa a considerar também uma consulta já passada,
  não cancelada, que tenha anotações.
- *Aba inicial:* futura → "Antes"; no dia → "Durante"; já passou (realizada ou não marcada) → "Depois".
- *Aviso "já passou"* sai do rodapé para o topo, explicando por que marcar (os combinados seguem para a próxima).
- *Combinados no dia a dia:* o início mostra os combinados da última consulta de cada tipo (até 60 dias e
  enquanto não houver outra depois), com link para a consulta (`standingAgreements`).
- *Antes:* o resumo do período conta as datas com registros de pensamentos de morte (só a contagem).
- Conferido: psiquiatra e psicóloga têm combinados separados; a pauta em "Durante" marca o assunto
  como conversado nesta consulta; "Terminou" leva a "Depois".

**Gráficos:** auditados em todos os períodos (sem rótulos sobrepostos). Períodos longos rotulam os
meses no dia 1 (antes, o primeiro rótulo ficava no dia em que o período começava) e, até ~4 meses,
há marquinhas semanais.

## 22. Versão 1.16 — pensamentos de morte e autolesão visíveis

Na 1.14 o registro ficou separado de tudo (por privacidade). Usando o app como paciente, isso o
tornava quase inútil: o último humor do dia continuava "bem", nada ia para a pauta, nada aparecia
no histórico ou no gráfico. Agora o registro aparece onde a pessoa já olha:

- **Registro de humor:** logo abaixo da escolha do humor, "Também tive pensamentos de morte ou de me
  machucar". Ao salvar, abre esse registro com o mesmo horário e contexto.
- **Início:** os registros de hoje entram em "Registros de hoje" (borda e ícone próprios), a faixa
  dos 7 dias marca as datas, e, se o último humor do dia é de antes dos pensamentos, uma linha
  pergunta "como você está agora?".
- **Diário:** linha do tempo e calendário (ícone no dia, legenda, item no dia selecionado); o "+"
  ganha a opção. Some quando há filtros de conteúdo (humor, emoção, contexto…), que não se aplicam a ele.
- **Pauta:** "Levar para a pauta da próxima consulta" (ligado por padrão) mantém UM assunto aberto
  (`source: 'thoughts'`) que junta as datas — sem o conteúdo. Conversado, o próximo registro abre outro.
  Se a pessoa reescrever o texto, ele é preservado (`thoughtAgendaUpdate`).
- **Gráfico** (Trajetória e "Durante" da consulta): faixa e marca nas datas, legenda com a contagem,
  aviso no detalhe do ponto.
- **Ajustes → Calendário e tela inicial:** `showHardThoughts` (ligado) esconde tudo isso para quem
  divide o celular; o registro continua na página própria.

**O humor não é alterado nem criado automaticamente.** Pensamentos de morte nem sempre vêm com humor
"muito desagradável" (vazio, anestesia, uma calma súbita — esta, um sinal clínico relevante), e um
valor inferido misturaria nos gráficos o que a pessoa sentiu com o que o app deduziu. O app pergunta;
a pessoa escolhe.

## 23. Versão 1.17 — Círculo das Relações, pensamentos na consulta e "ver antes de editar"

**Círculo das Relações** (Mapa → Relações; `src/domain/relations.ts`, `src/features/map/Relations.tsx`):

- Esquema 6: coleção `people` e `moodEntries[].personIds`. O estado de uma relação é um **momento
  datado** (`history`), nunca sobrescrito — `withState` substitui só um momento da mesma data.
- Desenho em SVG: "eu" no centro, três anéis e "fora do círculo" (tracejado). Cada pessoa tem um
  **ângulo fixo** (ordenado por tipo de relação e nome), então mudar de proximidade é sempre um
  movimento radial — comparar com 3/6/12 meses mostra a posição anterior vazada e uma linha.
- Cor = tom (`tone`): faz bem (verde-azulado), mal-estar (vermelho), as duas coisas (metade de cada,
  com halo tracejado), pouco de cada (neutro). A aura cresce com a intensidade (o maior dos dois).
  Cores fixas em `--rel-good/--rel-hard/--rel-faint`, com variantes no modo escuro.
- Leituras (`readCircle`, `changesBetween`): perto com mal-estar, as duas coisas, mais longe que fez
  bem, aproximações e afastamentos — descritivas, cada pessoa em um só grupo.
- Humor: `PersonPicker` no registro de humor (cria pessoa sem lugar no círculo); `moodByPerson` dá a
  distribuição dos humores com cada pessoa, mostrada só com 3+ registros.
- Página da pessoa: visualização primeiro; "Atualizar como está esta relação" acrescenta um momento;
  gráfico do histórico; textos livres; registros de humor marcados (abrem no lugar).
- Privacidade: nomes ficam fora da busca, dos widgets e do PDF.

**Pensamentos na consulta.** A consulta lê os registros (`hardThoughts`) do período diretamente
(`SessionThoughts`, em Antes e Durante, fechado por padrão), em vez de depender só do item copiado
na pauta. Datas que não estão em nenhum item da pauta (registros anteriores à 1.16, pauta desligada,
data mudada) ganham "Pôr na pauta". Editar a data ou excluir um registro reconcilia o assunto aberto
(`thoughtAgendaReconcile`); texto reescrito pela pessoa é preservado.

**Ver antes de editar.** Humor (folha "Registro de humor", também a partir do gráfico, que agora abre
no lugar), pensamentos, experiências, acontecimentos e descobertas abrem em visualização (`.view-fields`),
com "Editar" explícito; "Cancelar" descarta; olhar e fechar não grava nada. Registros novos começam
em edição. Cartas e Situações já seguiam esse padrão.


## 24. Versão 1.17.1 — tela branca ao alternar humor e energia

**Causa.** No gráfico em linha, o ponto selecionado era guardado como *posição* em `visible`. Ao
desligar Humor ou Energia, `visible` encolhe (registros sem energia saem) e a posição antiga apontava
para fora da lista: `visible[sel]` virava `undefined`, e o eixo, que testava `selected !== null`,
lançava `TypeError` ao ler `.day`. Sem tratamento de erros de renderização, o React desmontava o app
inteiro (tela branca). Só acontecia com um ponto selecionado e registros sem energia — daí o "às vezes".

**Correção.** A seleção passa a ser a *identidade* do ponto (`ids[0]@t`): sobrevive à troca de série
se o ponto ainda está visível e some limpa se não está. `Evolution` (barras por período) ganhou a
mesma guarda. **Rede de segurança:** `ErrorBoundary` em volta das telas — um erro de desenho mostra
"Algo deu errado nesta tela" (dados intactos, "Tentar de novo" / "Ir para o início") e se reinicia a
cada troca de tela. Teste de regressão em `e2e/linechart.mjs`.

## 25. Versão 1.18 — exportar em Markdown e importação mais clara

**Markdown** (Ajustes → Seus dados → Texto; `src/data/markdown.ts`, função pura `buildMarkdown`):
período com atalhos (30 dias, 3 meses, 12 meses, desde o início) e seções de *conteúdo* — não as
do PDF, que são em boa parte gráficos. Detalhes de formato, escape e privacidade em
BACKUP_FORMAT §6. Decisões:

- Nomes do Círculo continuam fora por padrão (a promessa da 1.17 vale: busca, widgets, PDF e
  planilhas não os têm); no Markdown entram só se a pessoa marcar.
- Pensamentos de morte e autolesão: desligados, como no PDF; incluídos, o texto termina com o
  CVV (188) e o SAMU (192).
- Datas a partir da string (`mdDay`), nunca por `new Date(at).toISOString()`, para não trocar o dia
  nas bordas do período.

**Importação** (`detectWrongFile`, `replaceLoss`, `MergeReport.totalKept/totalIdentical/notes`,
`describeIssue`; `store.replaceAll` devolve a chave da cópia de segurança):

- Arquivo errado reconhecido (Markdown/CSV/PDF do app, não JSON); vazio e grande demais separados.
- Mesclar: prévia por coleção (novos · atualizados · "já está aqui"), "Nada a importar" desliga o
  botão, observações do reparo aparecem (antes eram descartadas).
- Substituir: aviso do que se perde (só aqui; alterado aqui depois do backup) com o convite a mesclar.
- Depois de importar: **Desfazer esta importação** restaura a cópia criada antes.
- Erros de validação em linguagem comum; o filtro do seletor aceita também `text/plain` e
  `application/octet-stream` (arquivos do Drive/e-mail chegam sem o tipo `json` — a verificação
  reconhece o que não for backup). Senha limpa ao abrir ou cancelar.
- Fora, de propósito: importar só parte dos registros válidos ou ignorar o checksum — a
  integridade do arquivo continua sendo tudo ou nada.

## 26. Versão 1.19 — segurança dos dados, releitura e lembretes

**Falha de leitura não apaga mais registros.** Antes, um erro ao *ler* o arquivo principal era tratado
como "não existe": o app abria vazio e a primeira gravação cobria os dados. Agora `StorageAdapter.read`
só devolve `null` se a chave realmente não existe; qualquer outro erro é tentado três vezes e, se
persistir, bloqueia gravações (`loadError`) e mostra "Não consegui abrir seus dados agora". Arquivo
ausente ou corrompido: usa-se `data.prev.json` ou a cópia de segurança válida mais nova, com aviso.
O mesmo vale para `device.json` (o PIN não some em silêncio). Falha de *gravação* aparece em todas as
telas com "Tentar de novo". Compartilhamento cancelado não conta como backup feito.

**Releitura** (`domain/review.ts`, `trajectory/Review.tsx`, `/trajetoria/releitura?k=week|month&d=`).
Junta o que estava espalhado por telas diferentes. Decisões:

- É leitura, não avaliação: sem nota, meta, sequência nem "melhor/pior que o mês passado".
- Os trechos de notas são espaçados no tempo, não escolhidos pelo humor, e a tela diz isso.
- Dia sem registro fica vazio, nunca neutro. A frase de abertura só cita o resultado mais comum com
  3 datas ou mais e sem empate.
- Pensamentos de morte e autolesão: só a contagem de datas, e só se `showHardThoughts` está ligado.
- Nomes do Círculo não aparecem (exceto se a própria pessoa os escreveu nas notas).
- Só o texto escrito é guardado (`reviews`, esquema 7), com camadas como nas respostas do Mapa.

**Avisos do Hoje** (`domain/nudges.ts`, `QuietNudge`): no máximo um por vez, dispensável, nunca depois
de um registro desagradável nem em dia com pensamento registrado. Backup: 30 dias e 10 registros novos
desde o último (ou uma semana de uso, se nunca houve); "Agora não" adia 14 dias. Convite para reler: do
dia 1 ao 7, com 5 datas ou mais no mês anterior.
Importar substituindo registra a data do arquivo como último backup; mesclar adia o aviso por 30 dias;
desfazer a importação devolve o que valia antes.

**Lembrete diário** (Ajustes → Diário): desligado por padrão, texto neutro. Em vez de uma repetição
infinita, agendam-se 14 avisos avulsos a cada abertura; assim o de hoje sai quando já há registro e tudo
para sozinho se a pessoa deixa o app de lado. Ids a partir de `DAILY_BASE`, fora da faixa das consultas.

**Desempenho e acessibilidade.** Contexto das linhas do Diário calculado uma vez por lista e primeira
pintura com 8 dias. Nenhuma tela rola para o lado em 320–393 px, inclusive com texto a 140%.
`e2e/all.sh` roda todas as suítes em paralelo.

**Não verificado em aparelho:** o código de erro nativo na leitura (`OS-PLUG-FILE-0008`, com conferência
por `readdir`), a detecção de compartilhamento cancelado e a entrega das notificações diárias.

## 27. Versão 1.20 — lembretes que funcionam no celular, e conexões

**O defeito.** O botão do lembrete diário não ligava no Android. O plugin de notificações é um Proxy que
responde a qualquer propriedade, inclusive `then`; devolvido por uma função `async`, o JavaScript o trata
como promessa e espera para sempre. Tudo em `platform/reminders.ts` passava por ali, então os lembretes
de **consulta** também nunca funcionaram no celular, e "Apagar tudo" não terminava (os dados saíam, mas a
tela não recarregava nem limpava os arquivos exportados). Agora o plugin é importado de forma estática e
usado direto. Um teste proíbe importação dinâmica de plugins.

**O segundo defeito, escondido atrás do primeiro.** O plugin agenda alarme exato por padrão; sem essa
permissão, que o app não pede, cada agendamento abriria a tela "Alarmes e lembretes" do Android. Todos os
avisos usam `isExactNotification: false`: podem atrasar.

**Por que os testes não viram.** Rodavam no navegador, onde o caminho nativo nem é executado.
`e2e/lib/native.mjs` simula o Android com a ponte real do Capacitor e o comportamento nativo que importa;
`e2e/v120.mjs` falha se o defeito for reposto.

**Avisos.**
- Três canais (Consultas, Lembrete diário, Cartas), que o Android deixa silenciar em separado. Se a criação
  falhar, usa-se o padrão: num canal inexistente o aviso é descartado em silêncio.
- Só um toque da pessoa pede permissão; a sincronização ao abrir nunca pergunta. Sem permissão, a tela
  explica e leva às configurações; ao voltar com ela concedida, tudo é agendado.
- Cartas podem avisar às 9h do dia de abrir (`letters.remind`), com texto que não diz que é uma carta.
- Faixas de ids: consultas abaixo de `DAILY_BASE`; diário até `LETTER_BASE`; cartas até 2^31.
- Lembrete de medicação ficou de fora: um aviso que pode atrasar bastante não serve para dose.

**Conexões.**
- Pessoas também em experiências e acontecimentos (`personIds`), reunidas em "Vivido junto" na página da
  pessoa. Como no humor, os nomes ficam fora da busca, dos widgets, do PDF e do CSV, e só entram no
  Markdown se a pessoa marcar essa parte.
- Releitura: o que se escreveu pode virar descoberta ou assunto da pauta, e volta depois como camada antiga.
- A busca cobre consultas, pauta e medicamentos. O assunto criado a partir dos pensamentos difíceis fica
  fora, como os próprios pensamentos.
- Respostas do Mapa abrem para ler; editar pede "Editar", como no resto do app desde a 1.17.

**Voltar de um rascunho novo.** Sair em menos de 0,6 s gravava o texto e trazia a pessoa de volta ao editor
(`onCreated` rodava na saída). `useAutosave` não o chama mais ao desmontar.

Os campos novos são opcionais, com valor padrão: o esquema continua o 7.

**Nova identidade do app.** A chave de assinatura das versões até a 1.19 se perdeu com o ambiente onde
estava, e o Android só aceita atualização por cima com a mesma chave. Em vez de pedir para desinstalar
primeiro (o que apagaria os dados antes de conferir o backup), o app passou a ser
`app.palimpsesto.diario`, com chave nova: instala ao lado do antigo, que só sai depois da conferência. O
`namespace` Java continua `app.palimpsesto`. As boas-vindas ganharam "Já tenho um backup" e, num app
vazio (`isFresh`), importar é um toque só.

**Não verificado em aparelho:** entrega real das notificações e o atraso em cada fabricante.
