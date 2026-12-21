# Visualizador de Wired

**Site:** https://wiredswiki.com/visualizador/ · **Código:** https://github.com/leonardobm19/visualizador · **Discord:** [The Wired Faculty](https://discord.gg/habbowired), para tirar dúvidas de wired

Quer contribuir? Veja o [CONTRIBUTING.md](CONTRIBUTING.md).

Mostra stacks, montagens e quartos de wired do Habbo em 3D, no mesmo ângulo do jogo e com as imagens reais dos mobis. Abre um preset do [G-Presets](https://github.com/sirjonasxx/G-Presets) (o arquivo que o `:ep` salva) e, ao clicar numa caixa, mostra:
- o nome da caixa;
- a posição e o número na pilha;
- a configuração, com os mesmos campos da janela do jogo;
- os mobis que ela escolhe, ligados por linhas no desenho.

Também dá para **montar à mão**, sem arquivo nenhum: escolher as caixas wired e qualquer mobi de chão do Habbo, empilhar, configurar e baixar como preset. E dá para **compartilhar por link**: o link leva o preset inteiro, e ninguém precisa trocar arquivo.

*English: a 3D viewer and editor for Habbo wired stacks. It opens G-Presets presets in the browser, explains each box's settings, lets you build stacks by hand and share them by link. The interface is in Brazilian Portuguese. Code under the MIT licence.*

É um projeto de fã, sem ligação com o Habbo nem com a Sulake.

## Rodar no seu computador

Precisa do Python 3.8 ou mais novo e, para desenhar os mobis, do [Pillow](https://pypi.org/project/pillow/) (`pip install pillow`). Na pasta do projeto:

```
python ferramentas/servidor.py
```

Depois abra `http://localhost:8767/`. Para ver um exemplo: `http://localhost:8767/?p=exemplos/ponteiro-de-variavel.json`.

O servidor local manda o navegador conferir cada arquivo antes de usar a cópia guardada, manda os mesmos cabeçalhos de segurança do site publicado e responde os links curtos e as imagens dos mobis, guardando os dois numa pasta temporária.

## O que tem aqui

| Pasta ou arquivo | O que é |
|---|---|
| `web/` | O site: `index.html`, `visualizador.js`, `estilo.css` e os dados em `web/dados/`. É estático e não usa biblioteca nenhuma. |
| `visualizar.py` | Gera uma vista em **arquivo único**: um `.html` com tudo dentro, que abre com dois cliques e sem internet. |
| `servidor/` | Os serviços do site: links curtos (`links.py`) e imagens dos mobis (`mobis.py`, que usa `desenho.py` e `swf_furni.py`), com os modelos para instalar no servidor. |
| `ferramentas/` | Servidor local, testes, publicação e as ferramentas que geram os dados. |

## Ver o que está atrás

No painel, em **Exibição**:
- **Afastar os stacks:** separa os pisos nas duas direções ao mesmo tempo.
- **Afastar as linhas no X:** separa só as colunas (cada valor de x).
- **Afastar as linhas no Y:** separa só as fileiras (cada valor de y). Bom para ver uma fileira de variáveis escondida atrás dos stacks.
- **Esconder em volta do selecionado:** ao selecionar uma caixa, os outros stacks numa área em volta dela somem, com os nomes e as marcas, até a seleção acabar. O padrão é 5 × 5; dá para escolher 3 × 3 até 11 × 11, todos os outros stacks, ou não esconder. Os mobis que a caixa escolhe continuam visíveis.

O chão mostra só a grade, do canto do preset em diante, mais a fileira e a coluna das coordenadas.

Ao selecionar uma caixa, o que está na frente dela também fica transparente, mesmo fora da área.

## Ler a configuração

Ao clicar numa caixa, o painel mostra a configuração do mesmo jeito que o modo Editar: os mesmos campos, na mesma ordem, com os valores escritos por extenso (por exemplo Variável g_button, Dono global, Operação Somar, Valor 1). Depois vêm o atraso, os mobis escolhidos e de onde vêm os mobis e os usuários. Os números crus do preset ficam fechados em **Dados técnicos**.

## Montar à mão (botão Editar)

1. **Novo** começa do zero; **Editar** também funciona em cima de um preset aberto.
2. Na paleta da esquerda, escolha o que colocar e clique no chão. Clicar num stack põe em cima dele. A ferramenta continua ativa para pôr várias; **Esc** solta.
   - **Aba Wired:** as caixas, por categoria ou pela busca.
   - **Aba Mobis:** qualquer mobi de chão do Habbo, com o ícone do jogo. Procure pelo nome (sem precisar de acento) ou pelo nome de classe, filtre por categoria ou só os BC, e use "Usados por último" para voltar aos mobis recentes. Ao escolher um mobi, o cartão de baixo mostra o tamanho, a altura e as cores; **Girar** escolhe a direção em que ele vai entrar. Mobis maiores que um piso ocupam todos os pisos deles, e o que for posto em cima fica na altura certa.
3. Clique numa caixa para configurar no painel:
   - nome do stack, texto, atraso, opções;
   - **variáveis por nome**: a caixa de variável ganha um nome, e as caixas que usam variável (Mudar Valor, Dar, Condição, Texto de variável, Ponteiro) escolhem esse nome numa lista;
   - operação, comparação, dono (mobi, usuário, global, contexto) e valor;
   - Mandar Sinal: uma vez, para cada mobi ou para cada usuário;
   - **mobis escolhidos**: "Escolher no desenho" e clique nos mobis (de novo para tirar);
   - uma anotação livre e a marca (vermelho, amarelo, azul) com o texto.
4. **Subir/Descer** troca a ordem na pilha, **x±1/y±1** move o stack inteiro, **Girar** (passa só pelas direções que o mobi tem), **Apagar** (ou Delete). **Ctrl+Z** desfaz.
   - **Atalhos do jogo:** **Alt + clique** pega a caixa, que passa a seguir o mouse; o clique seguinte solta no piso ou em cima do stack de destino, e as caixas que estavam em cima dela descem (**Esc** cancela). **Ctrl + clique** remove a caixa. Com a tecla apertada, a caixa sob o mouse fica azul (mover) ou vermelha (remover).
5. No botão **Exportar**, no topo:
   - **Preset do G-Presets**: vai para a pasta `presets` do G-Presets e é impresso com `:ip`. O canto do que está na tela vira o piso do `:ip`, então uma exportação `:ep` de um quarto também sai como preset normal;
   - **Pacote do visualizador**: guarda tudo (nomes, marcas, anotações, passos) e abre de novo aqui;
   - **Imagem**: o que está na tela.

O trabalho fica guardado no navegador como rascunho: na tela inicial aparece o botão "Continuar o rascunho".

Cada caixa nova sai com a configuração de fábrica do catálogo do jogo, e o que for mudado no painel vai para o preset. Os campos com nome cobrem 168 caixas, decodificadas a partir de exportações reais. As caixas que não têm nada para configurar, como o Começo de Jogo, não mostram campo nenhum.

**Blocos de letra e número BC** (`bc_alpha1_*_recolorable`): o desenho e o painel mostram o caractere de cada bloco. O bloco de número mostra o seu estado (0 a 9); cada letra é um mobi próprio. No modo Editar:
- **Mostra:** troca o número ou a letra. As letras da lista são só as já vistas numa exportação ou no cache do jogo (A B C D E F J K L P Q R S T X Y).
- **Cor:** as cores da paleta BC já vistas em exportações reais; o servidor do jogo recusa cores fora dela.
- Os outros mobis que não são caixas wired ganham o campo **Estado**. O G-Presets aplica o estado na impressão.

## Compartilhar por link

O botão **Compartilhar** gera um link que já leva o preset dentro: as caixas, os nomes dos stacks, as marcas, as anotações e os passos. Quem abrir vê tudo e pode baixar o preset em **Exportar**.

**Link longo** (`#w1=…`)
- O pacote vai depois do `#` do link, comprimido (formato `w1`: JSON compacto, deflate e base64url). O navegador nunca manda essa parte ao servidor, então nada fica guardado em lugar nenhum.
- **Tamanho:** cerca de 800 caracteres para 25 caixas, 2.000 para 35, 7.400 para 170 e 49.000 para um quarto de 1.885 mobis. O navegador abre qualquer um desses tamanhos, mas o **Discord não aceita mensagens com mais de 2.000 caracteres** (4.000 com Nitro). A janela do Compartilhar avisa quando passar disso.

**Link curto** (`#s=…`)
- O botão **Encurtar link** troca o link longo por um de poucas dezenas de caracteres. Para isso, o texto do link longo fica guardado no site, no serviço de `servidor/links.py`.
- O mesmo preset sempre ganha o mesmo link. Um link que ninguém abre por um ano é apagado.
- O botão só aparece quando o site tem esse serviço (a linha `<meta name="vw-links">` do `index.html` diz onde ele fica). No arquivo único e numa cópia do site sem o serviço, só existe o link longo.

**Nos dois**
- Ao editar um preset que veio por link, o link some da barra de endereço, para recarregar a página não desfazer a edição. O trabalho continua no rascunho, e o Compartilhar gera um link novo.
- Um link cortado ou alterado não abre e mostra um aviso.
- No arquivo único (`.html` aberto com dois cliques), o link só funciona no mesmo computador.

## Coordenadas

As coordenadas são as **do quarto**, no formato **y:x**. O piso onde se dá o `:ip` é o **y1:x1**:
- **Preset:** o canto (0,0) do preset vai para o quarto em y1:x1.
- **Exportação `:ep all`:** o G-Presets já grava as coordenadas reais do quarto, então elas ficam como estão.
- **Outro caso:** dá para mudar no painel, em Exibição.

As caixas de um stack contam **de baixo para cima**: o ativador é a caixa 1.

## Gerar uma vista em arquivo único

```
python visualizar.py "<pasta do G-Presets>/presets/<preset>.json" --titulo "Quarto X"
```

Aceita presets e exportações do G-Presets e pacotes do próprio visualizador.

**O que sai:** o `.html` e o `.pacote.json`, na pasta `saida/` (ou na pasta dada em `--saida`). O pacote é o arquivo que a versão web abre.

**Opções:**
- `--marcas arquivo.json`: marca caixas pela posição. Exemplo:
  ```json
  [{"pos": "y2:x5#3", "tipo": "mao", "texto": "Escolha p_ptr, Somar 1"}]
  ```
  - `#3` é a caixa 3 de baixo para cima.
  - Os tipos são `mao` (vermelho), `conferir` (amarelo) e `info` (azul).
- `--passos arquivo.json`: cria um passo a passo para tutoriais. Exemplo:
  ```json
  [{"titulo": "Ponteiro", "texto": "...", "marcas": [1, 2], "pisos": ["y2:x4"]}]
  ```
  - Cada passo destaca as caixas e os pisos dele e apaga o resto.
  - As setas do teclado avançam e voltam.
- `--descricao`, `--deslocamento X,Y`: o deslocamento é o piso do quarto onde fica o canto do preset.
- `--sem-rede`: não busca no Habbo as imagens dos mobis que o site não traz; eles ficam como bloco.

Os mobis que não estão em `web/dados/` são desenhados a partir dos arquivos do Habbo, pelo mesmo código do serviço de imagens, e entram no `.html`. Eles ficam guardados na mesma pasta temporária do servidor local, então cada mobi é baixado uma vez só.

O `visualizar.py` também abre os planos de uma impressora de wired que não faz parte deste repositório. Ela só é usada quando a pasta `impressora-wired` está ao lado desta; sem ela, o resto funciona igual.

## Dados e imagens dos mobis

Os dados de `web/dados/` já vêm prontos no repositório:
- `wired.json`: o nome em português de cada caixa, os campos da janela dela e o modelo de preset que o editor usa. A lista está atualizada até **20/12/2026**: caixas lançadas depois ainda não aparecem no Editar. Ao atualizar a lista, troque também essa data aqui e nas duas linhas do `web/index.html` que a mostram (na paleta e na tela inicial);
- `sprites.json` e `sprites/`: as imagens dos mobis, em cada direção e estado, com a posição de cada uma.

As duas ferramentas que geram esses dados leem arquivos que **não estão neste repositório** (o catálogo de caixas do autor e o cache do jogo). Elas ficam aqui para mostrar como os dados são feitos:
- `ferramentas/extrair_sprites.py` lê os `.swf` que o cliente do Habbo guarda em `%LOCALAPPDATA%\Microsoft\Windows\INetCache` e monta cada mobi igual ao quarto. Precisa do [Pillow](https://pypi.org/project/pillow/). A biblioteca só cresce: para incluir mobis novos, entre no jogo num quarto que tenha esses mobis e rode o script de novo. Depois de mudar o desenho (`servidor/desenho.py`), `--refazer` desenha de novo só os mobis que já estão nela.
- `ferramentas/info_wired.py` gera o `wired.json`.

### Serviço de imagens (`servidor/mobis.py`)

O site traz pronta só a biblioteca acima. Qualquer outro mobi de chão vem deste serviço, que roda junto do site:
- **Lista de mobis:** baixa a lista oficial do Habbo Brasil (`furnidata`) e a atualiza uma vez por dia. O menu do Editar recebe uma versão enxuta (nome, tamanho, categoria, BC e cores) com cerca de 200 KB.
- **Imagens sob demanda:** na primeira vez que alguém pede um mobi, o serviço baixa o arquivo dele do servidor de imagens do Habbo, desenha cada direção e estado (com as cores das variações `*n`) e guarda o resultado. Depois disso, o mobi sai da pasta, sem baixar de novo. Só desenha de novo quando o Habbo publica uma revisão nova do mobi.
- **Ícones:** usa o ícone do próprio Habbo e, quando ele não existe, uma miniatura do desenho.
- `x` e `x*0` são o mesmo mobi: o Habbo lista alguns só com `*0`, e o serviço aceita os dois nomes.
- **Como o desenho segue o jogo** (`servidor/desenho.py`):
  - a cor 0 de uma variação também pinta (a Lâmpada do Dragão de Fogo é `*0`, vermelha);
  - um quadro que a animação pede e o arquivo não tem fica sem desenho, como no jogo. Por isso o estado normal das lâmpadas sai sem o fogo, que só existe no estado aceso;
  - camadas de luz (`ink="ADD"`) somam luz ao que está atrás: o fundo preto delas não vira caixa preta;
  - uma imagem do arquivo pode ter vários nomes (o Habbo reaproveita a imagem de um quadro em outros), e todos valem.
- **Versão do desenho:** quando o desenho muda, suba `VERSAO_DESENHO` em `servidor/mobis.py` e rode `ferramentas/versao.py`. O serviço desenha cada mobi de novo, e a página passa a pedir as imagens com `?v=` novo, então o navegador não fica com as antigas guardadas.

Ao abrir um preset, a página pede ao serviço só os mobis que ela não tem. Um mobi que nem o serviço consegue desenhar aparece como um bloco simples do tamanho dele, com a cor do mobi quando é recolorível. Sem o serviço (por exemplo, abrindo o `index.html` direto do disco), o Editar mostra só as caixas wired e os mobis da biblioteca.

## Aparência

- **Cores e medidas:** são as variáveis no começo do `web/estilo.css`. As cores por tipo de caixa são `--trg`, `--act`, `--cnd`, `--slc`, `--xtra` e `--var`.
- **Logo:** a caixa wired vai embutida no `web/index.html`, para o arquivo único funcionar sem internet. Nada de fontes ou arquivos de fora.
- **Chão e etiquetas do palco:** são desenhados no `web/visualizador.js` (`desenharChao` e `pilula`).
- **Sem nada aberto,** aparece só a tela inicial. O painel, a busca, Editar, Compartilhar e Exportar aparecem quando um preset é aberto.
- **Voltar à tela inicial:** clique no logo ou no nome do site. O endereço é limpo, e o que estava sendo montado à mão continua no rascunho.
- **Avisos de erro** aparecem numa faixa no alto do palco, sem tirar a tela que estava aberta.
- Os `id` da página são usados pelo script: num redesenho, mantenha todos.

## Segurança

O risco principal é um preset, pacote ou link feito por outra pessoa, com valores trocados para rodar código na página de quem abre. Há três camadas contra isso:

- **Validação na entrada** (`validar()` em `web/visualizador.js`): tudo que vem de fora passa por ela antes de ser usado, seja arquivo, link, rascunho, `?p=` ou vista em arquivo único. Um valor do tipo errado é recusado, com um aviso que diz o campo. Limites: arquivo de até 20 MB, 20.000 mobis, pisos de 0 a 199 e textos de até 10.000 caracteres.
- **Escape na saída:** todo valor escrito no painel passa por `esc()`.
- **Política do navegador (CSP):** a página só roda o próprio script e só carrega arquivos do próprio site. Um script que escapasse das duas camadas acima não rodaria. No arquivo único, a política libera só os dois scripts dele, pelo hash.

Outros cuidados:

- **`?p=`** só abre um `.json` do mesmo site.
- **Caixa Web API:** uma exportação `:ep` de um quarto com essa caixa guarda as duas chaves da API em texto puro, na configuração dela. O visualizador apaga essa configuração no momento em que lê o arquivo e avisa na tela. Assim as chaves não chegam ao rascunho, ao link, ao pacote, ao preset baixado nem à vista em arquivo único. O painel mostra só se o arquivo tinha chave de leitura e de escrita. O arquivo original continua com elas: não compartilhe esse arquivo.
- **Editor:** uma mudança que deixaria o projeto fora das regras é desfeita com um aviso, então o rascunho sempre abre de novo.
- **Marcas de "feito"** ficam em `vw:feitos:<título>`, separadas do rascunho (`vw:rascunho`).

**Links curtos.** É a única parte que recebe dados de quem visita, então é nela que um arquivo malicioso poderia chegar ao servidor. O `servidor/links.py`:
- aceita só o texto de um link (`w1`), com até 400.000 caracteres;
- abre o texto com limite de tamanho e recusa o que não tiver a forma de um pacote do visualizador (a validação completa é a do navegador, que valida de novo ao abrir o link);
- recusa um pacote em que a caixa Web API ainda tenha configuração;
- guarda o texto como dado, fora da pasta do site, num arquivo com nome feito por ele mesmo, e só devolve esse texto dentro de um JSON, nunca como página;
- limita os links por visitante e o espaço total, e não tem endereço que liste os links;
- não registra o endereço de quem cria ou abre um link.

**Imagens dos mobis.** O `servidor/mobis.py`:
- recebe só nomes de classe de mobi, e recusa qualquer nome fora do formato do Habbo;
- busca arquivos só em `https://www.habbo.com.br` (a lista) e `https://images.habbo.com` (os mobis), segue redirecionamentos só para esses dois endereços e recusa qualquer outro;
- abre os arquivos do Habbo com limite de tamanho (8 MB por arquivo, 64 MB descompactado, 4096 × 4096 pixels por imagem);
- limita os desenhos por visitante e no total, desenha no máximo 3 mobis ao mesmo tempo e para de guardar quando a pasta chega a 4 GB;
- devolve as imagens re-codificadas por ele mesmo, nunca o arquivo do Habbo como veio;
- não registra o endereço de quem pede.

A página só fica sabendo dos nomes de classe dos mobis sem imagem: o preset em si não sai do navegador.

O visualizador não julga o que as caixas fazem no jogo. Antes de imprimir um preset de outra pessoa, olhe as caixas na vista 3D.

Achou uma falha? Veja o [SECURITY.md](SECURITY.md).

## Testes

```
node ferramentas/testar_validacao.js
python ferramentas/testar_links.py
python ferramentas/testar_mobis.py
```

- O primeiro passa a validação do site nos exemplos (devem abrir sem mudar nada) e em 30 presets quebrados de propósito (devem ser recusados), e confere que a configuração da caixa Web API é apagada. Para testar outros arquivos, passe os caminhos.
- O segundo sobe o serviço de links curtos numa pasta temporária e confere o que ele aceita e tudo o que deve recusar.
- O terceiro testa o serviço de imagens sem internet, com um Habbo de mentira: a lista, o desenho e as cores, as falhas, os limites e as respostas HTTP.

Depois de mudar `web/visualizador.js`, `web/estilo.css` ou o `VERSAO_DESENHO` de `servidor/mobis.py`, rode `python ferramentas/versao.py`: ele põe um número de versão nos links do `index.html` (`visualizador.js?v=…`) e na tag `vw-mobis` (`data-v`), para o navegador não ficar com a cópia antiga guardada.

## Publicar a sua cópia

O site é a pasta `web/`: basta enviar para qualquer hospedagem estática.
- Sem o serviço de links curtos, tire a linha `<meta name="vw-links">` do `index.html`, e o botão Encurtar não aparece.
- Sem o serviço de imagens, tire a linha `<meta name="vw-mobis">`: o Editar fica só com as caixas wired e a biblioteca de `web/dados/`.

Para um tutorial que deve ficar fixo no site, ponha o `.pacote.json` em `web/exemplos/` e use o endereço `…/?p=exemplos/<nome>.json`.

### Num servidor com nginx

Os modelos estão em `servidor/`:
- `nginx.exemplo.conf`: os blocos `location` do site e do serviço, com os cabeçalhos de segurança. O servidor local manda os mesmos cabeçalhos, então o que é testado aqui é o que vai ao ar.
- `visualizador-links.service`: o serviço de links curtos no systemd, com um usuário só dele, sem acesso ao resto do servidor e sem acesso à internet.
- `visualizador-mobis.service`: o serviço de imagens no systemd, também com um usuário só dele. Ele precisa de internet para buscar os arquivos do Habbo e do Pillow (`apt install python3-pil`).

Instalação, uma vez só:
1. copie `servidor/links.py` para `/opt/visualizador-links/` e `servidor/visualizador-links.service` para `/etc/systemd/system/`;
2. `systemctl daemon-reload && systemctl enable --now visualizador-links`;
   - para as imagens, copie `servidor/mobis.py`, `desenho.py`, `swf_furni.py` e `links.py` (o limite de pedidos vem dele) para `/opt/visualizador-mobis/` e `servidor/visualizador-mobis.service` para `/etc/systemd/system/`, e rode `systemctl enable --now visualizador-mobis`;
3. cole os blocos do `nginx.exemplo.conf` no `server` do seu site, rode `nginx -t` e recarregue o nginx.

Depois, para enviar cada versão nova, copie `publicar.exemplo.json` para `publicar.local.json`, preencha o endereço do servidor e as pastas, e rode:

```
python ferramentas/publicar.py
```

Ele roda os testes, envia a pasta `web/` e troca a pasta do site de uma vez, guardando a versão anterior ao lado. Se o `links.py` ou os arquivos do serviço de imagens mudaram, ele também os atualiza e reinicia o serviço. `--simular` mostra o que seria enviado, sem conectar.

- **Endereço:** se puder, use um subdomínio só para o visualizador. O rascunho e as marcas ficam guardados por endereço no navegador, e assim um problema num site não alcança o outro. Numa pasta de um site maior (como `…/visualizador/`), os cabeçalhos do modelo valem só para essa pasta.
- **Só HTTPS**, e sem listagem de pastas (`autoindex off`, que é o padrão).
- Para tirar um link curto do ar: `python links.py --pasta /var/lib/visualizador-links --apagar <id>`.

## Contribuir

Veja o [CONTRIBUTING.md](CONTRIBUTING.md). Em resumo: abra uma issue contando o que quer mudar, mantenha o site sem bibliotecas e rode os três testes antes de enviar.

## Licença

O código está sob a licença [MIT](LICENSE).

As imagens dos mobis e os nomes das caixas são do Habbo (Sulake) e não fazem parte dessa licença (veja o [NOTICE](NOTICE)). Eles estão aqui como em qualquer fansite, só para mostrar os stacks.
