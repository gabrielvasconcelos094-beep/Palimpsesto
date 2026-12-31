# Palimpsesto

Aplicativo pessoal de autoconhecimento, registro emocional e reflexão — **local-first**, sem
conta, sem internet, sem anúncios. Android (APK) construído com React + TypeScript + Capacitor.

> *Palimpsesto*: manuscrito raspado e reescrito, em que as camadas antigas continuam
> discretamente visíveis. No app, respostas e descobertas podem ser reescritas sem apagar
> as versões anteriores.

O Palimpsesto **não é um instrumento clínico**: não faz diagnósticos nem substitui
acompanhamento psicológico ou psiquiátrico.

## Instalar

O APK pronto está em [`release/Palimpsesto-1.20.0.apk`](release/). No Android:
copie o arquivo para o aparelho, abra-o e permita "instalar apps desconhecidos" para o
gerenciador de arquivos quando pedido. Requer Android 7.0 ou superior.

> **Vindo da 1.19 ou anterior:** a 1.20 tem outra identidade (a chave antiga se perdeu) e instala ao
> lado da anterior. Exporte um backup completo no app antigo, toque em "Já tenho um backup" no novo e
> só desinstale o antigo depois de conferir.
>
> **Atualizações:** para instalar uma versão nova *por cima* (mantendo os dados), ela precisa
> ser assinada com a mesma chave. Se isso não for possível, exporte um backup antes,
> desinstale, instale a nova versão e importe o backup.

> **Versão de teste:** `./gradlew :app:assembleDebug` gera o "Palimpsesto teste", que instala ao lado
> do app, com dados separados.

## O que o app faz

| Aba | Conteúdo |
|---|---|
| **Hoje** | Busca geral; **widgets** na tela inicial (ver abaixo); registro do humor em um toque; os **últimos 7 dias** num relance (o resultado de cada data; dias vazios ficam vazios); registros do dia; cartas que chegaram; situações próximas; uma "camada antiga" para reler; uma pergunta opcional; um aviso discreto e dispensável quando faz tempo que não há backup; atalho "Para dias difíceis". |
| **Diário** | Experiências com **registro de pensamentos** (adaptado do RPD); humor (valência −2…+2 com nomes e símbolos personalizáveis, várias emoções, energia, atividades, indicadores opcionais, contexto, anotação), experiências e acontecimentos da linha do tempo — **inclusive retroativos** (agora, hoje, ontem ou outra data; horário exato, período do dia ou sem horário). Linha do tempo, calendário com "registrar neste dia", filtros combináveis e edição completa de registros antigos. |
| **Mapa** | 14 fichas (identidade, preferências, necessidades, valores, limites, emoções, relações, hábitos, enfrentamento, desejos, história de vida, pensamentos e crenças, sofrimento e cuidado, existência e sentido) com 137 perguntas reflexivas e anotações livres; respostas com histórico em camadas; perguntas e fichas próprias; favoritas. **Descobertas** com grau de confiança (hipótese → recorrente → consolidada), histórico de mudanças e experiências que as sustentam. **Círculo das Relações**: quem está mais perto, o que cada relação sustenta e o que pesa, com mudanças ao longo do tempo. |
| **Guia** | **Minhas emoções** (como cada emoção aparece em você, o que vem junto e um guia pessoal para lidar com ela); **Repertório** (o que faz bem, estratégias, o que desgasta) com avaliações por circunstância; **Situações** (viagem, festa, dia difícil…) que reúnem o que *você* já registrou, com lista de cuidados e registro de como foi; **Cartas** para si, lacradas até uma data. |
| **Consultas** (no Guia) | Consultas com data, horário e lembrete opcional (texto discreto), preparo (como estive, pauta, perguntas, pedidos) e o que ficou depois; medicamentos em uso e anteriores, com histórico de doses e observações; pauta de assuntos; questionários PHQ-9 e GAD-7 com histórico e mudança relevante; plano de segurança; resumo em PDF para levar à psiquiatria ou à psicologia. Base científica em [docs/PESQUISA.md](docs/PESQUISA.md). |
| **Trajetória** | Visão geral (distribuição por registro ou por data — toque num nível para ver os registros, **gráfico em linha de humor e energia**, comparação com o período anterior, "O que seus registros mostram") e categorias: dias e horários (com índice médio por dia da semana), evolução com comparação de quaisquer duas semanas, meses ou intervalos e estabilidade e instabilidade das avaliações, sono, calendário com um símbolo por data, emoções, energia, atividades e estratégias, linha do tempo, padrões por contexto e regularidade. **Releitura** da semana ou do mês: o que aconteceu, trechos das suas notas, o que ajudou e o que você percebeu, com um espaço para guardar o que quiser lembrar. Mesmos filtros do Diário. Relatório em PDF. |
| **Ajustes** | Dois estilos visuais (Editorial minimalista e Editorial orgânico), paleta dos gráficos (do tema, vibrante, aurora, natureza, mar e coral), seis famílias de símbolos da escala, 10 paletas (cada uma clara e escura), editor de temas com prévia e verificação de contraste, tipografia e tamanho do texto, nomes da escala, emoções, indicadores, **lembrete diário** opcional, backup/importação, exportação em Markdown, CSV e PDF, PIN + biometria, tela privada, apagar tudo. |

## Widgets da tela inicial (Android)

Toque e segure na tela inicial → *Widgets* → *Palimpsesto*:

- **Humor (4×1, redimensionável):** cinco "poços" circulares, cada um tingido com a cor do seu
  nível, com o símbolo da família escolhida em Ajustes → Escala de humor. Tocar em um abre o
  registro de humor já com aquele nível selecionado (pronto para salvar). Sem texto: só os
  símbolos, em qualquer tamanho.
- **Atalhos (3×1, redimensionável):** três tiles pastel só com ícones — humor, experiência e
  acontecimento; cada um abre a tela de criação correspondente.
- **Planta do dia (1×1, redimensionável):** a planta do seu humor de **hoje** (a mesma regra do
  calendário). Sem registro hoje, só o vaso com terra — ausência não é humor ruim — e nada se
  acumula de um dia para o outro. Com PIN ativado, mostra só o vaso. Tocar abre o registro.

Seguem o tema (claro/escuro), o estilo visual e os símbolos escolhidos, funcionam com o app
fechado e se atualizam quando essas escolhas mudam. Com PIN ativado, o toque leva primeiro à
tela de bloqueio. Humor e atalhos mostram só símbolos; a planta do dia mostra o resultado de hoje (exceto com PIN). Os nomes dos níveis ficam disponíveis
para leitores de tela.
Detalhes técnicos em [docs/ARQUITETURA.md](docs/ARQUITETURA.md) (seção 8).

## Desenvolvimento

Requisitos: Node 20+; para o APK, JDK 21 e Android SDK (plataforma 36, build-tools 36).

```bash
npm install
npm run dev          # app no navegador (http://localhost:5173), dados no IndexedDB
npm test             # 285 testes (Vitest)
npm run typecheck
npm run lint         # oxlint
npm run check        # tipos + lint + testes (o mesmo que o CI)
npm run build        # gera dist/
```

No modo de desenvolvimento, o console expõe `__pal.seed()` para carregar dados de exemplo.

### Gerar o APK

```bash
npm run build && npx cap sync android
cd android
echo "sdk.dir=/caminho/para/android-sdk" > local.properties
./gradlew assembleRelease      # app/build/outputs/apk/release/app-release.apk
```

A assinatura de release lê `android/keystore.properties` (não versionado):

```properties
storeFile=/caminho/palimpsesto-release.jks
storePassword=...
keyAlias=palimpsesto
keyPassword=...
```

ou as variáveis `PALIMPSESTO_KEYSTORE`, `PALIMPSESTO_KEYSTORE_PASSWORD`,
`PALIMPSESTO_KEY_ALIAS` e `PALIMPSESTO_KEY_PASSWORD`. Sem elas, gera-se um APK não assinado
(use `assembleDebug` para testes).

Ícones e telas de abertura: `node scripts/icons.mjs` (a partir de `assets/icon.svg`).
Capturas de tela: `npx vite --port 5179 & node e2e/screens.mjs <tema> <light|dark>`.
Testes de interface: `npx vite --port 5179 &` e `bash e2e/all.sh` (todas as suítes, quatro por vez; `JOBS=2` em máquinas menores).
Testes nativos dos widgets (precisam de um dispositivo ou emulador):
`cd android && ./gradlew :app:assembleDebug :app:assembleDebugAndroidTest`, instale os dois APKs e rode
`adb shell am instrument -w -e class app.palimpsesto.WidgetRenderTest app.palimpsesto.diario.teste.test/androidx.test.runner.AndroidJUnitRunner`.
Recursos padrão e pré-visualizações dos widgets: `node scripts/widgets-assets.mjs`.
Regressão do estilo minimalista: `BASE=<url> node e2e/style-snapshot.mjs saida.json` na versão
anterior e na atual, e compare os arquivos.

## Documentação

- [Arquitetura e decisões](docs/ARQUITETURA.md) — tecnologia, armazenamento, segurança,
  temas, reorganização das áreas, análise de padrões, estrutura do código.
- [Formato de backup](docs/BACKUP_FORMAT.md) — estrutura, criptografia, validação,
  importação, compatibilidade.

## Melhorias recomendadas para versões futuras

1. **Validar em aparelhos reais e remover a permissão INTERNET** do manifesto (o app já não faz conexões; a permissão só é usada pelo WebView para servir o conteúdo local).
2. **Cifrar o arquivo local** com chave do Android Keystore (ou SQLCipher), depois de testes
   em aparelhos de vários fabricantes.
3. **Conferir o texto dos questionários** (PHQ-9, GAD-7) com a tradução oficial em português.
4. **Linha do tempo de uma descoberta** com os registros de humor que a sustentam.
5. **Anexos** (fotos, áudio) em experiências e cartas.
6. **Sincronização opcional e cifrada de ponta a ponta** entre aparelhos do próprio usuário
   (por arquivo em pasta escolhida, sem servidor próprio).
7. Versão iOS (o código já é compatível com Capacitor iOS).
8. Tradução da interface.

## Licença das fontes e bibliotecas

Fraunces, Cormorant Garamond, Lora e Inter (SIL Open Font License); React, Capacitor, Zod,
jsPDF, Lucide (licenças MIT/ISC/Apache).
