# Como contribuir

Obrigado por querer ajudar. O visualizador é pequeno de propósito: um site estático, sem bibliotecas, que qualquer pessoa consegue ler e hospedar.

## Antes de começar

Abra uma issue contando o que você quer mudar ou o erro que achou. Para um erro, diga o que fez, o que esperava e o que apareceu. Se puder, anexe o preset que causa o problema.

**Nunca anexe uma exportação de um quarto que tenha a caixa Web API.** O `:ep` guarda as chaves da API do quarto dentro do arquivo. Abra o arquivo no visualizador e baixe o preset por lá, em Exportar: ele sai sem as chaves.

## Rodar e testar

```
python ferramentas/servidor.py          # o site em http://localhost:8767/
node ferramentas/testar_validacao.js    # a validação do que vem de fora
python ferramentas/testar_links.py      # o serviço de links curtos
python ferramentas/testar_mobis.py      # o serviço de imagens dos mobis
```

Depois de mudar `web/visualizador.js`, `web/estilo.css` ou o `VERSAO_DESENHO` de `servidor/mobis.py`, rode `python ferramentas/versao.py`.

Teste no navegador o que você mudou, com um dos exemplos de `web/exemplos/`, e confira se o console não mostra erro.

## Regras do código

- **Sem bibliotecas e sem arquivos de fora.** O site precisa funcionar como arquivo único, sem internet.
- **Tudo que vem de fora é validado.** Um campo novo do preset ou do pacote ganha a regra dele em `validar()`, e um caso quebrado em `ferramentas/testar_validacao.js`.
- **Todo valor escrito na página passa por `esc()`.**
- **Nada de `onclick="…"` no HTML nem de `<script>` solto.** A política de segurança da página bloqueia os dois.
- **Os `id` da página são usados pelo script.** Num redesenho, mantenha todos.
- **Só caixas e códigos comprovados.** Um nome de classe, uma opção ou um código só entra se foi visto numa exportação real ou nos arquivos do jogo. Nada de adivinhar.
- Os comentários do código são em inglês. Os textos da tela são em português do Brasil.

## O que entra e o que não entra

Entra: correções, caixas novas com o formato comprovado, melhorias de leitura da configuração, do editor e de acessibilidade.

Não entra: dependências novas, rastreadores, anúncios, e qualquer coisa que mande os presets de quem visita para um servidor sem a pessoa pedir.

## Enviar a mudança

1. Faça um fork e crie um branch para a sua mudança.
2. Faça commits pequenos, com uma frase que diga o que mudou.
3. Abra o pull request explicando o que mudou e como você testou.

Ao enviar, você concorda que a sua contribuição fica sob a licença [MIT](LICENSE) do projeto.
