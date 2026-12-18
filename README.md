# FM LP 1.1

Player pessoal para quem mantém a própria coleção de música. A biblioteca reúne álbuns, faixas avulsas e playlists. A tela **Escutas** mostra o tempo ouvido e as músicas mais tocadas por período e por aparelho.

- Importe músicas locais, pesquise por artista ou tag e use **Misturar tudo** para ouvir a coleção inteira.
- Clique com o botão direito para organizar playlists. Arraste as faixas para mudar a ordem.
- Experimente os sete temas, escolha as cores do player e toque na capa para entrar em tela cheia. No teclado, use F para alternar e Esc para sair.
- Registre uma lembrança no diário ou abra **Revisitar** para retomar uma escuta.

As quatro faixas de demonstração permitem experimentar o player antes da primeira importação. Elas ficam fora das estatísticas.

## Executar no Windows

Instale o Node.js 24 com npm, o Rust estável com o destino MSVC, o Microsoft C++ Build Tools com desenvolvimento para desktop e o WebView2 Runtime. Na pasta que contém o arquivo `package.json`, execute no PowerShell

```powershell
npm ci
npm run tauri dev
```

Para gerar o aplicativo, execute `npm run tauri build`. O Tauri chama o Vite e gera o pacote no diretório de saída do Cargo. Os utilitários opcionais yt-dlp e FFmpeg permitem importar áudio por um link autorizado.

Consulte o [guia de uso e migração](LEIA-ME.txt) antes de restaurar dados de outra instalação. As músicas do Windows continuam na pasta Music do aplicativo com o identificador `com.musicplayer.app`.

## Usar no navegador

Depois de executar `npm ci`, escolha uma das opções.

| Comando | Resultado |
| --- | --- |
| `npm run dev` | Abre o servidor de desenvolvimento local na porta 1420. |
| `npm run portable` | Gera um HTML independente em `web/index.html`. |
| `npm run build:pwa` | Gera os arquivos web em `dist-pwa/` e o servidor com os arquivos incorporados em `dist-site/server/index.js`. |

No iPhone, abra a instalação web pelo Safari e escolha **Compartilhar → Adicionar à Tela de Início**. Abra pelo ícone antes de importar os áudios. No Android, use a opção de instalar o aplicativo no Chrome. Confira o indicador **Offline pronto** e teste em modo avião.

As músicas importadas no navegador ficam no IndexedDB do aparelho. Use sempre o mesmo perfil e mantenha os originais. Ao limpar os dados do site ou trocar o endereço, a coleção local pode ficar inacessível. O HTML avulso usa a troca por arquivo.

## Compartilhar escutas

O player funciona localmente sem uma conta. Em **Escutas → Sincronizar**, escolha um nome para cada aparelho. Em **Compartilhar por arquivo ou Google Drive**, exporte o JSON e selecione **Combinar escutas** no outro aparelho. Para atualizar o primeiro, devolva o JSON combinado. **Restaurar dados** substitui a organização e o histórico local.

A troca reúne as 8 mil escutas mais recentes. Cada reprodução tem um identificador. Reenviar a mesma reprodução preserva o maior tempo ouvido. As escutas da versão 1.0 usam horário e metadados da faixa para reconhecer duplicatas. O JSON de escutas inclui nome do aparelho, identificação da escuta, data, duração ouvida, título, artista e álbum. Os áudios, caminhos locais, playlists, cores e anotações ficam de fora.

### Sincronização opcional com um servidor privado

A conta depende de uma instalação HTTPS privada do player. O repositório deixa o endereço a cargo de quem configura a instalação.

1. Execute `npm run build:pwa`. O módulo em `dist-site/server/index.js` serve a interface, o modo offline e a rota `POST /api/escutas`.
2. Use um ambiente de Workers com um bucket R2 privado ligado a `BUCKET`. O servidor pressupõe um gateway autenticado que remove qualquer cabeçalho de identidade vindo do cliente e injeta `oai-authenticated-user-id` com uma identidade estável por usuário. Restrinja o acesso direto ao servidor. Sem esse gateway, mantenha apenas o modo local ou adapte a autenticação antes de ativar a rota.
3. No Windows, defina `FM_LP_SYNC_ORIGIN` com a origem HTTPS da instalação de confiança. Use só o protocolo e o domínio, sem caminho ou credenciais. Por exemplo, substitua o endereço fictício abaixo antes de iniciar o app ou compilar.

```powershell
$env:FM_LP_SYNC_ORIGIN = "https://player.example.org"
npm run tauri dev
```

A origem definida ao compilar pode ser substituída pela variável de ambiente ao iniciar o executável. O PC abre uma sessão temporária no navegador e exige confirmação da troca. A versão web pode sincronizar automaticamente enquanto estiver aberta e visível. O servidor separa os arquivos por conta e refaz a combinação quando duas gravações coincidem.

## Testes

```powershell
npm test
npm run test:pwa
cargo test --manifest-path src-tauri/Cargo.toml
```

O primeiro comando verifica a fila, as playlists e a combinação dos históricos. O segundo compila o servidor e testa acesso, gravações simultâneas e leitura dos arquivos offline com armazenamento simulado. O terceiro executa os testes Rust e requer as dependências nativas.

O teste de interface cria MP3 temporários e exige FFmpeg no PATH, Python e Playwright. Use `CHROME_BIN` para indicar um Chromium instalado e `FM_HTML` para apontar um HTML já gerado.

```powershell
npm run portable
python -m pip install playwright
python -m playwright install chromium
python tests/smoke.py
```

## Estrutura do projeto

| Arquivos | Função |
| --- | --- |
| `src/App.tsx`, `src/ui.tsx`, `src/personal.tsx` | Navegação, controles, biblioteca, diário e estatísticas. |
| `src/model.ts`, `src/usePlayer.ts` | Fila, reprodução e contagem do tempo ouvido. |
| `src/storage.ts`, `src/transfer.tsx` | Armazenamento, importação, backup e transferência. |
| `src/listens.ts`, `src/sync.tsx` | Validação dos históricos, combinação e comunicação entre aparelhos. |
| `src-tauri/src/` | Comandos nativos, controle Wi-Fi e conexão temporária com o navegador. |
| `pwa/` | Cache offline, sincronização com o servidor e testes web. |
| `scripts/sintese.py` | Geração das faixas instrumentais de demonstração com NumPy, SciPy e FFmpeg. |

Veja os [créditos dos componentes de terceiros](CREDITOS.txt).
