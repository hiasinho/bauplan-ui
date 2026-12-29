# frozen_string_literal: true
require "minitest/autorun"
require "tmpdir"
require_relative "../lib/bauplan_ui"
require "action_view"
require "action_view/helpers"
require "nokogiri"

class ReleaseTest < Minitest::Test
  def test_public_names_match_the_installed_assets
    gemspec = Gem::Specification.load(File.join(BauplanUI::ROOT, "bauplan_ui.gemspec"))
    assert_equal "bauplan_ui", gemspec.name
    assert_equal BauplanUI::VERSION, gemspec.version.to_s
    assert_equal ["bauplan-ui"], gemspec.executables
    assert_equal ["phlex"], gemspec.runtime_dependencies.map(&:name)
    assert_includes gemspec.files, "lib/bauplan_ui/en.json"
    assert_empty gemspec.files.grep(%r{\A(?:rubocop|apps)/})
    %w[vendor/assets/bauplan-ui/bauplan-ui.css vendor/assets/bauplan-ui/bauplan-ui.js vendor/assets/bauplan-ui/theme.js
       lib/bauplan_ui/phlex_integration.rb assets/component-tokens.json stylelint/package.json stylelint/index.mjs stylelint/tokens.json
       tools/preview.mjs tools/focus.mjs assets/modules/native_fields.css examples/decision_dialog.rb assets/theme.js examples/revision_board.rb examples/revision_board.css
       examples/revision_board.states.mjs docs/COMPONENTS.md].each { |file| assert_includes gemspec.files, file }
    plugin = JSON.parse(File.read(File.join(BauplanUI::ROOT, "stylelint/package.json")))
    assert_equal BauplanUI::VERSION, plugin.fetch("version")

    Dir.mktmpdir do |root|
      require "open3"
      cli = File.join(BauplanUI::ROOT, "bin/bauplan-ui")
      output, status = Open3.capture2e(RbConfig.ruby, cli, "install", chdir: root)
      assert status.success?, output
      %w[css js].each do |ext|
        installed = File.read(File.join(root, "public/bauplan-ui/bauplan-ui.#{ext}"))
        assert_equal BauplanUI.asset(ext), installed
        refute_match(/timbre|\btmb\b/i, installed)
      end
    end
    refute_match(/timbre|\btmb\b/i, BauplanUI.contract.to_json)
  end

  def test_doctor_checks_installed_files_without_repairing_or_booting_the_app
    require "open3"
    cli = File.join(BauplanUI::ROOT, "bin/bauplan-ui")
    Dir.mktmpdir do |root|
      run = ->(*arguments) { Open3.capture2e(RbConfig.ruby, cli, *arguments, chdir: root) }
      default = "public/bauplan-ui"
      output, status = run.call("doctor")
      refute status.success?
      assert_equal ["missing"], JSON.parse(output).fetch("assets").values.uniq
      refute Dir.exist?(File.join(root, default))
      [[], ["local assets"]].each do |args|
        assert run.call("install", *args).last.success?
        directory = File.join(root, args.first || default)
        assert_equal File.binread(File.join(BauplanUI::ROOT, "assets/theme.js")), File.binread(File.join(directory, "theme.js"))
        report, ok = run.call("doctor", *args)
        assert ok.success?, report
        assert_equal BauplanUI::VERSION, JSON.parse(report)["version"]
        File.unlink(File.join(directory, "bauplan-ui.css"))
        script = File.join(directory, "bauplan-ui.js")
        File.write(script, "old")
        report, ok = run.call("doctor", *args)
        refute ok.success?
        assert_equal({"bauplan-ui.css" => "missing", "bauplan-ui.js" => "different", "theme.js" => "ok"},
                     JSON.parse(report).fetch("assets"))
        assert_equal "old", File.read(script)
      end
      refute run.call("install", "--typo").last.success?
    end
  end

  def test_reference_jobs_and_live_examples
    reference = JSON.parse(File.read(File.join(BauplanUI::ROOT, "test/reference.json")))
    assert_empty reference["components"] - BauplanUI.catalog.keys
    BauplanUI.catalog.each do |name, meta|
      assert BauplanUI.registry.key?(name), name
      refute_empty meta.fetch("description")
      [meta.fetch("example"), *meta.fetch("variants", {}).values].each do |node|
        html = BauplanUI.render(node)
        refute_empty html
        assert_equal html, BauplanUI.render(JSON.parse(node.to_json))
      end
    end
  end

  def test_nested_restrictions_and_diagnostics
    screen = {ui:"settings",title:"Do not nest",groups:[]}
    %w[stack grid split cluster].each do |layout|
      bad = {ui:"card",children:[{ui:layout,children:[screen]}]}
      assert_equal "$.children[0].children[0]", assert_raises(BauplanUI::Invalid) { BauplanUI.validate(bad) }.path
    end
    base = {ui: :data_table, label:"Tracks", columns:[{key:"duration",label:"Seconds",type:"number"}],rows:[]}
    assert_includes BauplanUI.render(base), "No records yet"
    bad = base.merge(rows:[[{value:"nine"}]])
    e = assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :stack,children:[base,bad]) }
    assert_equal "$.children[1].rows[0][0].value",e.path
    %w[calendar date_picker].each do |kind|
      assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui:kind, label:"Due", name:"from", mode:"range") }
    end
    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :dialog,title:"Open",trigger:{ui: :button,label:"Open",type:"submit"},children:[]) }
  end

  def test_layout_recipes_and_dialog_in_action_slots
    BauplanUI.compose(:arrangement,kind: :layout,required:{children: :children}) { |n| {ui: :stack,children:n[:children]} }
    layout={ui: :arrangement, children:[{ui: :card,children:[], footer:[BauplanUI.catalog["dialog"]["example"]]}]}
    assert_includes BauplanUI.render(layout), "show-modal"
    assert_includes BauplanUI.render(ui: :cluster,children:[layout]), "show-modal"
    bad = layout.merge(children:[{ui: :settings,title:"Settings",groups:[]}])
    assert_raises(BauplanUI::Invalid) { BauplanUI.render(ui: :card,children:[bad]) }
  end

  def test_shipped_accents_match_the_default_theme
    values = ->(css) { css.scan(/--(?:signal|accent|on-accent):#[0-9a-f]{6}/) }
    assert_equal values.call(BauplanUI.theme({})), values.call(File.read(File.join(BauplanUI::ROOT, 'assets/bauplan-ui.css')))
  end

  def test_rails_upload_encoding
    view = ActionView::Base.with_empty_template_cache.empty.extend(BauplanUI::Helper)
    html = view.bauplan_ui_form({ui: :fieldset, label: "Media", children: [
      {ui: :file_upload, name: "track[files][]", multiple: true, label: "Tracks"}
    ]}, url: "/tracks", local: true)
    assert Nokogiri::HTML5.fragment(html).at_css('form[enctype="multipart/form-data"] fieldset input[type=file][multiple]')
  end

  def test_rails_fragment_ids
    fragments = 2.times.map do
      view=ActionView::Base.with_empty_template_cache.empty.extend(BauplanUI::Helper)
      view.bauplan_ui(ui: :field,label:"Name",hint:"Use a short name")
    end
    dom=Nokogiri::HTML5.fragment(fragments.join)
    assert_equal 4, dom.css("[id]").map { |el| el["id"] }.uniq.size
    dom.css("label").each { |el| assert dom.at_css("input##{el['for']}") }
  end
end
