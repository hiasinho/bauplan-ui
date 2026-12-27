# frozen_string_literal: true
module Site
  def verify_guide
    bad = {ui: 'stack', children: [
      {ui: 'input', label: 'Project title', id: 'project_title', hint: 'As it appears on the drawing set.'},
      {ui: 'input', label: 'Architect', id: 'project_title'}
    ]}
    good = bad.merge(children: [bad[:children][0], bad[:children][1].merge(id: 'project_architect')])
    issue = BauplanUI.lint(bad, document: true).fetch(0)
    raise 'Verification example drifted' unless issue[:code] == 'duplicate_id' && BauplanUI.lint(good, document: true).empty?
    page('verify.html', 'BauplanUI Verify', 'Docs', description: 'Check a component tree for invalid properties, duplicate IDs and links to missing controls.') do
      <<~HTML
      <article class="wrap guide prose"><div class="page-head"><div class="eyebrow">Agent tools · v#{BauplanUI::VERSION}</div><h1>BauplanUI Verify</h1><p>Two valid inputs can share an ID. Then both labels focus the first input. Run <code>check</code> on the component tree and <code>lint</code> on the HTML it produces.</p></div>
      <nav class="guide-nav"><a href="#check">Check a tree</a><a href="#lint">Find broken links</a><a href="#response">Rails response</a><a href="#focus">Keyboard focus</a><a href="#rubocop">RuboCop</a><a href="#repair">Repair an example</a><a href="#evidence">Release checks</a></nav>
      <h2 id="check">Check a tree</h2><p>Start with the <a href="schema.json">JSON Schema</a> for editor completion and structural checks. Use the <a href="contract.json">contract</a> for component examples, interaction rules and Rails bindings. The Ruby renderer expands recipes, checks dates and validates combinations of properties.</p>
      #{code("bundle exec bauplan-ui schema input > input.schema.json\nbundle exec bauplan-ui example input > field.json\nbundle exec bauplan-ui check --all field.json", 'Terminal')}
      <p>Read the JSON output even when the command exits with status 1. Fix each path in <code>issues</code> and run the check again. Some rules need valid inputs before they can run. Omit <code>--all</code> to stop at the first error. Use <code>-</code> to read from standard input.</p>
      <h2 id="lint">Find broken links between controls</h2><p>Add <code>nokogiri</code> to the development bundle for HTML5 parsing. After validating the tree, <code>lint</code> checks IDs, labels, ARIA references, popovers and error links. It also detects nested controls. A missing target produces a warning in a fragment and an error with <code>--document</code>. Duplicate IDs always produce errors.</p>
      #{code("bundle exec bauplan-ui lint field.json\nbundle exec bauplan-ui lint --document screen.json\nbundle exec bauplan-ui -r examples/extension.rb check --all examples/extension.json", 'Terminal · source checkout')}
      <p>In Ruby use <code>BauplanUI.diagnose(node)</code>, <code>BauplanUI.lint(node, document: true)</code> or <code>BauplanUI.schema</code>. Load only trusted extensions with <code>-r</code>. An extension registered with <code>example:</code> can be checked like a built-in node: pipe <code>example NAME</code> into <code>check</code>. For model bindings, test the actual Rails view with the model, not an isolated JSON fragment. See <a href="forms.html">Rails forms</a>.</p>
      <p><code>impossible_condition</code> points to an <code>equals</code> value missing from a radio group or select. This is a warning in fragments and an error in documents. Disabled choices count. Free text, ambiguous sources, selects without enabled options and controls with their own <code>data-controller</code> or <code>data-*-target</code> are skipped. A <code>data-action</code> alone does not exempt a control. Check dynamically replaced options in the browser.</p>
      <h2 id="response">Check a Rails response</h2>
      #{readme("Check a Rails response")}
      <h2 id="focus">Check keyboard focus</h2>
      #{readme("Check keyboard focus")}
      <h2 id="rubocop">Check literals with RuboCop</h2>
      #{readme('RuboCop')}
      <h2>Repair a duplicate ID</h2><p>Both fields use <code>project_title</code>. The build runs <code>lint</code> on this example and prints the paths to both IDs below.</p>
      #{code(JSON.pretty_generate(bad), 'screen.json')}
      #{code(JSON.pretty_generate(issue), 'lint --document · issues[0]')}
      <details id="repair"><summary>Show the repair and try both labels</summary>
      #{code(JSON.pretty_generate(good), 'screen.json · corrected')}
      <div class="preview"><div class="mount">#{BauplanUI.render(good)}</div></div></details>
      <h2 id="evidence">What we test before release</h2><p>We generate component trees from the registry and check that they render. We compare submitted values and nested IDs against Rails form helpers for both the builder and JSON forms. Playwright tests keyboard and pointer input in Chromium, Firefox and WebKit. We review screenshot changes in both themes.</p>
      <p>Nightly tests try random actions on disposable fixtures. If a sequence fails, reproduce it with the fewest steps you can and add a regression test. The installed gem does not need these test tools.</p>
      <div class="cta">#{anchor('How to run the tests', REPO + '#bauplanui-verify')}</div></article>
      HTML
    end
  end
end
