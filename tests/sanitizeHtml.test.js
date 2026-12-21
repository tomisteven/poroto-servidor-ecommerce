const cleanHtml = require('../src/utils/sanitizeHtml');

describe('sanitizeHtml (blog editorial)', () => {
  it('conserva los componentes visuales del blog con sus clases', () => {
    const input = [
      '<p class="blog-lead">Una intro con <strong>negritas</strong>.</p>',
      '<div class="blog-stat-grid">',
      '<div class="blog-stat is-orange"><span class="blog-stat-value">73%</span><span class="blog-stat-label">Texto breve</span></div>',
      '</div>',
      '<div class="blog-chart"><p class="blog-chart-title">Gráfico</p>',
      '<div class="blog-bar-row"><span class="blog-bar-label">Proteína</span>',
      '<progress class="blog-progress is-teal" value="25" max="100">25%</progress>',
      '<span class="blog-bar-value">25%</span></div>',
      '<p class="blog-chart-note">Valores orientativos.</p></div>',
      '<div class="blog-faq"><details open><summary>¿Pregunta?</summary><p>Respuesta.</p></details></div>',
      '<ol class="blog-steps"><li><strong>Paso</strong><p>Texto.</p></li></ol>',
      '<ul class="blog-checklist is-warning"><li>Ítem</li></ul>',
      '<div class="blog-table-wrap"><table><thead><tr><th scope="col">A</th></tr></thead><tbody><tr><td colspan="2">1</td></tr></tbody></table></div>',
      '<blockquote class="blog-quote"><p>Cita</p><cite>Equipo</cite></blockquote>',
      '<figure class="blog-figure"><time datetime="2026-01-01">enero</time><figcaption>Epígrafe</figcaption></figure>',
    ].join('');

    const output = cleanHtml(input);

    expect(output).toContain('<p class="blog-lead">Una intro con <strong>negritas</strong>.</p>');
    expect(output).toContain('<div class="blog-stat-grid">');
    expect(output).toContain('<div class="blog-stat is-orange"><span class="blog-stat-value">73%</span><span class="blog-stat-label">Texto breve</span></div>');
    expect(output).toContain('<progress class="blog-progress is-teal" value="25" max="100">25%</progress>');
    expect(output).toContain('<div class="blog-faq"><details open><summary>¿Pregunta?</summary><p>Respuesta.</p></details></div>');
    expect(output).toContain('<ol class="blog-steps">');
    expect(output).toContain('<ul class="blog-checklist is-warning">');
    expect(output).toContain('<th scope="col">A</th>');
    expect(output).toContain('<td colspan="2">1</td>');
    expect(output).toContain('<cite>Equipo</cite>');
    expect(output).toContain('<time datetime="2026-01-01">enero</time>');
  });

  it('elimina scripts, estilos, iframes, eventos y URLs peligrosas', () => {
    const input = [
      '<p class="blog-lead" onclick="alert(1)" style="color:red">Hola</p>',
      '<script>alert("xss")</script>',
      '<style>body{display:none}</style>',
      '<iframe src="https://evil.example"></iframe>',
      '<div id="root" data-x="1">Texto</div>',
      '<a href="javascript:alert(1)">Mal link</a>',
      '<a href="https://porotopetshop.com.ar/blog">Link ok</a>',
      '<img src="https://res.cloudinary.com/demo/image/upload/x.jpg" onerror="alert(1)" alt="Foto">',
      '<progress value="10" max="100" onmouseover="alert(1)">10%</progress>',
    ].join('');

    const output = cleanHtml(input);

    expect(output).not.toMatch(/<script/i);
    expect(output).not.toMatch(/<style/i);
    expect(output).not.toMatch(/<iframe/i);
    expect(output).not.toMatch(/onclick|onerror|onmouseover|style=|javascript:/i);
    expect(output).not.toContain('id="root"');
    expect(output).not.toContain('data-x');
    expect(output).toContain('<p class="blog-lead">Hola</p>');
    expect(output).toContain('<a href="https://porotopetshop.com.ar/blog" rel="noopener noreferrer">Link ok</a>');
    expect(output).toContain('<img src="https://res.cloudinary.com/demo/image/upload/x.jpg" alt="Foto" />');
    expect(output).toContain('<progress value="10" max="100">10%</progress>');
  });

  test('neutraliza vectores de los avisos de sanitize-html 2.17 con la allowlist actual', () => {
    const input = [
      '<a href="javascript:alert(1)" action="javascript:alert(1)">a</a>',
      '<form action="javascript:alert(1)"><button formaction="javascript:alert(1)">b</button></form>',
      '<img src="https://res.cloudinary.com/demo/x.jpg" data="javascript:alert(1)" poster="javascript:alert(1)" background="javascript:alert(1)">',
      '<meta http-equiv="refresh" content="0;url=javascript:alert(1)">',
      '<noscript><img src="x" onerror="alert(1)"></noscript>',
      '<textarea><img src="x" onerror="alert(1)"></textarea>',
      '<a href="//evil.example">proto</a>',
    ].join('');

    const output = cleanHtml(input);

    expect(output).not.toMatch(/<form|<button|<meta|<noscript|<textarea/i);
    expect(output).not.toMatch(/javascript:|onerror|\saction=|\sformaction=|\sdata=|\sposter=|\sbackground=/i);
    expect(output).not.toContain('//evil.example');
    expect(output).toContain('<img src="https://res.cloudinary.com/demo/x.jpg" />');
  });
});
