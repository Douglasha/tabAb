# TabAb Slideshow

Extensão **Manifest V3 (MV3)** compatível com **Google Chrome**, **Microsoft Edge** e **Brave** em **Windows** e **Linux**.

Alterna automaticamente entre abas abertas em **múltiplas janelas independentes**, com atualização opcional em segundo plano e **pausa inteligente quando o usuário interage** com qualquer painel.

## Principais Recursos

- **Múltiplas janelas independentes:** cada janela do navegador tem seu próprio status (ativo / pausado / parado), intervalo de atraso e configuração de atualização — ideal para múltiplos monitores e TVs de monitoramento.
- **Pausa inteligente por interação:** detecta mouse, cliques, teclado, rolagem e troca manual de aba — **inclusive dentro de `<iframe>`s** (Power BI, Grafana, Looker Studio, Metabase, Tableau).
  - Pausa **somente a janela onde houve interação** (as outras janelas/monitores continuam rodando normalmente).
  - Exibe um aviso discreto no canto inferior direito com contagem regressiva e botão **Retomar** (opcional).
  - Retoma automaticamente após o tempo configurado de inatividade (padrão: 30 segundos).
- **Atualização em segundo plano (sem piscar a tela):**
  - *Antes de exibir (padrão):* recarrega a próxima aba oculta alguns segundos antes da troca para dados sempre frescos.
  - *Logo após sair:* recarrega a aba que acabou de sair de foco, dando o ciclo inteiro para painéis pesados carregarem.
  - *Desativada:* apenas alterna entre as abas.
- **Indicador visual por janela na barra de ferramentas:**
  - Ícone **cinza**: parado nesta janela.
  - Ícone **verde** + contagem regressiva (ou `ON`): slideshow ativo nesta janela.
  - Ícone **âmbar** + `||`: pausado por interação nesta janela.
- **Modo clique direto (opcional):** nas Opções Globais, você pode ativar o modo clássico em que clicar no ícone da barra inicia/para o slideshow imediatamente (e o clique direito abre as opções).
- **Autoinício ao abrir o navegador:** ideal para quiosques e TVs de monitoramento.
- **Atalhos de teclado (funcionam em tela cheia `F11`):**
  - `Alt+Shift+S` — Iniciar / parar o slideshow na janela em foco.
  - `Alt+Shift+R` — Retomar imediatamente quando pausado por interação.

## Como Instalar (Windows e Linux)

A mesma pasta funciona sem alterações no **Chrome**, **Edge** e **Brave**:

1. Abra a página de extensões do navegador:
   - **Chrome:** `chrome://extensions`
   - **Brave:** `brave://extensions`
   - **Edge:** `edge://extensions`
2. Ative a opção **Modo do desenvolvedor** (*Developer mode*).
3. Clique em **Carregar sem compactação** (*Load unpacked*).
4. Selecione a pasta deste projeto (`tabAb`).
5. Clique no ícone de quebra-cabeça na barra superior do navegador e **fixe** o **TabAb Slideshow** na barra de ferramentas.

> **Dica para arquivos locais (`file://`):** se quiser usar a pausa por interação em páginas HTML locais, abra os detalhes da extensão na página de extensões e ative *"Permitir acesso a URLs de arquivo"*.

## Dicas de Tela Cheia

- **Windows / Linux:** pressione `F11` para entrar ou sair da tela cheia.
- **ChromeOS:** `Ctrl+Shift+F` ou Menu > Zoom > Tela cheia.
- **macOS:** `⌘+Ctrl+F` ou botão verde da janela.
