# frozen_string_literal: true
module Site
  def verify_guide
    bad = {ui: 'stack', children: [
      {ui: 'input', label: 'Release title', id: 'release_title', hint: 'As it appears on the cover.'},
      {ui: 'input', label: 'Artist', id: 'release_title'}
    ]}
    good = bad.merge(children: [bad[:children][0], bad[:children][1].merge(id: 'release_artist')])
    issue = Timbre.lint(bad, document: true).fetch(0)
    raise 'Verification example drifted' unless issue[:code] == 'duplicate_id' && Timbre.lint(good, document: true).empty?
    page('verify.html', 'Timbre Verify', 'Docs', description: 'Validate authored trees, find broken HTML references and repair a Rails interface with structured diagnostics.') do
      <<~HTML
      <article class="wrap guide prose"><div class="page-head"><div class="eyebrow">Agent tools · v#{Timbre::VERSION}</div><h1>Timbre Verify</h1><p>Two fields can pass the component contract and still point to the same control. Check the tree first, then check what the browser will read.</p></div>
      <nav class="guide-nav"><a href="#check">Check a tree</a><a href="#lint">Find broken links</a><a href="#repair">Repair an example</a><a href="#evidence">Release checks</a></nav>
      <h2 id="check">Check a tree</h2><p>Start with the <a href="schema.json">JSON Schema</a> for editor completion and structural checks. Use the <a href="contract.json">contract</a> for component examples, interaction rules and Rails bindings. The Ruby renderer is authoritative for cross-field rules, recipe expansion and valid dates.</p>
      #{code("bundle exec timbre schema input > input.schema.json\nbundle exec timbre example input > field.json\nbundle exec timbre check --all field.json", 'Terminal')}
      <p>Read the JSON on stdout, even on exit 1. Repair the independent errors in <code>issues</code> by path, then run the check again. A dependent rule may only run once its inputs are valid. Use <code>-</code> to read from stdin. Without <code>--all</code>, check keeps its original first-error format.</p>
      <h2 id="lint">Find broken links between controls</h2><p>Add <code>nokogiri</code> to the development bundle for HTML5 parsing. Lint runs the contract checks first, then checks IDs, labels, ARIA and popover references, error-summary links and nested interactive controls. Missing targets are warnings in a fragment, errors in a complete tree. Duplicate IDs always fail.</p>
      #{code("bundle exec timbre lint field.json\nbundle exec timbre lint --document screen.json\nbundle exec timbre -r examples/extension.rb check --all examples/extension.json", 'Terminal · source checkout')}
      <p>In Ruby use <code>Timbre.diagnose(node)</code>, <code>Timbre.lint(node, document: true)</code> or <code>Timbre.schema</code>. Load only trusted extensions. For model bindings, test the actual Rails view with the model, not an isolated JSON fragment. See <a href="forms.html">Rails forms</a>.</p>
      <h2>Repair a duplicate ID</h2><p>Both labels below would activate the first input. Lint reports the conflicting path as well as the original. This result is generated from the example when we build the guide.</p>
      #{code(JSON.pretty_generate(bad), 'screen.json')}
      #{code(JSON.pretty_generate(issue), 'lint --document · issues[0]')}
      <details id="repair"><summary>Show the repair and try both labels</summary>
      #{code(JSON.pretty_generate(good), 'screen.json · corrected')}
      <div class="preview"><div class="mount">#{Timbre.render(good)}</div></div></details>
      <h2 id="evidence">What we test before release</h2><p>Generated trees exercise the registry. A second suite compares Rails’ own form helpers with both Timbre authoring styles, including submitted values and nested IDs. Playwright checks keyboard and pointer behaviour across Chromium, Firefox and WebKit. People review visual differences in both themes.</p>
      <p>Nightly exploration uses disposable fixtures. A random failure is a lead, not a release verdict: reproduce the smallest case and add a deterministic regression. These tools are for development, not dependencies of the installed UI.</p>
      <div class="cta">#{anchor('Run the verification suite', REPO + '#timbre-verify')}</div></article>
      HTML
    end
  end
end
