# frozen_string_literal: true
require "minitest/autorun"
require_relative "../lib/timbre_ui"
require "action_view"
require "action_view/helpers"
require "nokogiri"

class ReleaseTest < Minitest::Test
  def test_reference_jobs_and_live_examples
    reference = JSON.parse(File.read(File.join(Timbre::ROOT, "test/reference.json")))
    assert_empty reference["components"] - Timbre.catalog.keys
    Timbre.catalog.each do |name, meta|
      assert Timbre.registry.key?(name), name
      refute_empty meta.fetch("description")
      [meta.fetch("example"), *meta.fetch("variants", {}).values].each do |node|
        html = Timbre.render(node)
        refute_empty html
        assert_equal html, Timbre.render(JSON.parse(node.to_json))
      end
    end
  end

  def test_nested_restrictions_and_diagnostics
    screen = {ui:"settings",title:"Do not nest",groups:[]}
    %w[stack grid split cluster].each do |layout|
      bad = {ui:"card",children:[{ui:layout,children:[screen]}]}
      assert_equal "$.children[0].children[0]", assert_raises(Timbre::Invalid) { Timbre.validate(bad) }.path
    end
    base = {ui: :data_table, label:"Tracks", columns:[{key:"duration",label:"Seconds",type:"number"}],rows:[]}
    assert_includes Timbre.render(base), "No records yet"
    bad = base.merge(rows:[[{value:"nine"}]])
    e = assert_raises(Timbre::Invalid) { Timbre.validate(ui: :stack,children:[base,bad]) }
    assert_equal "$.children[1].rows[0][0].value",e.path
    %w[calendar date_picker].each do |kind|
      assert_raises(Timbre::Invalid) { Timbre.validate(ui:kind, label:"Due", name:"from", mode:"range") }
    end
    assert_raises(Timbre::Invalid) { Timbre.validate(ui: :dialog,title:"Open",trigger:{ui: :button,label:"Open",type:"submit"},children:[]) }
  end

  def test_layout_recipes_and_dialog_in_action_slots
    Timbre.compose(:arrangement,kind: :layout,required:{children: :children}) { |n| {ui: :stack,children:n[:children]} }
    layout={ui: :arrangement, children:[{ui: :card,children:[], footer:[Timbre.catalog["dialog"]["example"]]}]}
    assert_includes Timbre.render(layout), "show-modal"
    assert_includes Timbre.render(ui: :cluster,children:[layout]), "show-modal"
    bad = layout.merge(children:[{ui: :settings,title:"Settings",groups:[]}])
    assert_raises(Timbre::Invalid) { Timbre.render(ui: :card,children:[bad]) }
  end

  def test_shipped_accents_match_the_default_theme
    values = ->(css) { css.scan(/--(?:signal|accent|on-accent):#[0-9a-f]{6}/) }
    assert_equal values.call(Timbre.theme({})), values.call(File.read(File.join(Timbre::ROOT, 'assets/timbre.css')))
  end

  def test_rails_upload_encoding
    view = ActionView::Base.with_empty_template_cache.empty.extend(Timbre::Helper)
    html = view.timbre_form({ui: :fieldset, label: "Media", children: [
      {ui: :file_upload, name: "track[files][]", multiple: true, label: "Tracks"}
    ]}, url: "/tracks", local: true)
    assert Nokogiri::HTML5.fragment(html).at_css('form[enctype="multipart/form-data"] fieldset input[type=file][multiple]')
  end

  def test_rails_fragment_ids
    fragments = 2.times.map do
      view=ActionView::Base.with_empty_template_cache.empty.extend(Timbre::Helper)
      view.timbre(ui: :field,label:"Name",hint:"Use a short name")
    end
    dom=Nokogiri::HTML5.fragment(fragments.join)
    assert_equal 4, dom.css("[id]").map { |el| el["id"] }.uniq.size
    dom.css("label").each { |el| assert dom.at_css("input##{el['for']}") }
  end
end
