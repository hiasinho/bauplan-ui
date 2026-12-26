require "minitest/autorun"
require "nokogiri"
require "action_view"
require "action_view/helpers"
require_relative "../lib/bauplan_ui"
require_relative "../studio/primitives"

class ContractTest < Minitest::Test
  def fragment(**node) = Nokogiri::HTML5.fragment(BauplanUI.render(node))

  def test_gallery_roundtrip_and_closed_markup
    Studio.primitives.values.flatten.each do |node|
      from_json = JSON.parse(JSON.generate(node))
      doc = fragment(**from_json)
      assert_empty doc.css("[style]")
      doc.css("[class]").each { |el| el["class"].split.each { |token| assert_match(/\Abpu-/, token) } }
    end
  end

  def test_rails_erb
    view = ActionView::Base.with_empty_template_cache.empty
    view.extend(BauplanUI::Helper)
    html = view.render(inline: '<%= bauplan_ui(ui: :button, label: label, type: :submit, data: {action: "click->test#save"}) %>', locals: {label: "Save <b>me</b>"})
    assert_includes html, "<button"
    assert_includes html, "Save &lt;b&gt;me&lt;/b&gt;"
    refute_includes html, "<b>"
    assert_equal "click->test#save", Nokogiri::HTML5.fragment(html).at_css("button[type=submit]")["data-action"]
  end

  def test_machine_repair
    e = assert_raises(BauplanUI::Invalid) { BauplanUI.render(ui: :stack, children: [{ui: :button, label:"Record", variant: "primry"}]) }
    assert_includes e.message, "$.children[0].variant"
    assert_includes e.message, "primary"
    [{style:"margin:0"}, {class:"test"}, {loading:1}, {icon_only:true}, {icon:"missing"}, {label:" "}, {data:{"bad key"=>"x"}}, {data:{variant:"danger"}}, {aria:{busy:"false"}}].each do |bad|
      assert_raises(BauplanUI::Invalid) { BauplanUI.render({ui: :button, label:"Record"}.merge(bad)) }
    end
  end

  def test_form_round_trip
    view = ActionView::Base.with_empty_template_cache.empty
    view.extend(BauplanUI::Helper)
    [false, true].each do |checked|
      node = {ui: :cluster,children:[{ui: :switch, label:"Share", name:"track[public]", checked:checked},
        {ui: :button, label:"Save", type:"submit"}]}
      html = view.bauplan_ui_form(node, url: "/tracks/42", method: :patch, local: true)
      doc = Nokogiri::HTML5.fragment(html)
      assert doc.at_css('form[action="/tracks/42"][method=post] input[name=_method][value=patch]')
      values = doc.css('input[name="track[public]"]').reject { |el| el["type"] == "checkbox" && !el.key?("checked") }
      assert_equal checked ? "1" : "0", values.last["value"]
    end
    refute fragment(ui: :checkbox, label:"Tags", name:"tag_ids[]").at_css('[type=hidden]')
  end

  def test_composed_slots
    BauplanUI.compose(:publish_track, kind: :action, required:{label: :text}) do |n|
      {ui:"button", label:n[:label], variant:"primary", data:{cmd:"publish"}}
    end
    BauplanUI.compose(:commit_panel, kind: :group, required_slots:{actions:[:action]}) do |n|
      {ui:"card", children:[],footer:n[:actions]}
    end
    node={ui: :commit_panel, actions:[{ui: :publish_track, label:"Publish", id:"submit", data:{turbo:"false"}}]}
    assert fragment(**node).at_css('footer button#submit[data-cmd=publish][data-turbo=false]')
    assert_raises(BauplanUI::Invalid) { BauplanUI.validate({ui: :commit_panel, actions:[]}) }
    assert_raises(BauplanUI::Invalid) { BauplanUI.render(ui: :commit_panel) }
    assert_raises(BauplanUI::Invalid) { BauplanUI.render(ui: :publish_track,label:"OK",data:{cmd:"override"}) }
    BauplanUI.compose(:invalid_action, kind: :action) { |_| {ui: :card,children:[]} }
    bad = assert_raises(BauplanUI::Invalid) { BauplanUI.validate({ui: :commit_panel,actions:[{ui: :invalid_action}]}) }
    assert_includes bad.message, "$.actions[0]>invalid_action"
    assert_raises(BauplanUI::Invalid) { BauplanUI.render(ui: :commit_panel,actions:[{ui: :badge,label:"bad"}]) }
  end

  def test_examples_are_portable
    %w[catalog settings].each do |file|
      node = JSON.parse(File.read(File.join(BauplanUI::ROOT, "examples/#{file}.json")))
      assert_match(/bpu-panel/,BauplanUI.render(node))
    end
    assert_raises(BauplanUI::Invalid) { BauplanUI.render(ui: :index, title:"Mix", headers:["Artist","Date"], rows:[[{ui: :text,text:"Hi"}]]) }
  end

  def test_scoped_ids
    node={ui: :stack, children:[{ui: :field,label:"Name"},{ui: :metric,title:"Plays",value:"5",points:[1,5],labels:["A","B"]}]}
    assert_equal BauplanUI.render(node), BauplanUI.render(node)
    refute_equal BauplanUI.render(node,scope:"foo"), BauplanUI.render(node,scope:"bar")
    view = ActionView::Base.with_empty_template_cache.empty.extend(BauplanUI::Helper)
    html = view.bauplan_ui(node) + view.bauplan_ui(node)
    ids = Nokogiri::HTML5.fragment(html).css('[id]').map { |el| el['id'] }
    assert_equal 4,ids.uniq.size
    assert_raises(BauplanUI::Invalid) { BauplanUI.render(node,scope:"bad scope") }
  end

  def test_action_and_field_states
    button = fragment(ui: :button, label:"Save", loading:true).at_css("button")
    assert_equal "button", button["type"]
    assert_equal "true", button["aria-busy"]
    assert button.key?("disabled")
    field = fragment(ui: :field, label:"Title", id:"title", error:"Required", name:"track[title]")
    assert_equal field.at_css("label")["for"], field.at_css("input")["id"]
    assert_equal field.at_css("span")["id"], field.at_css("input")["aria-describedby"]
    assert_raises(BauplanUI::Invalid) { BauplanUI.render(ui: :select,label:"Owner",options:{me:"Me"},value:"none") }
  end
end
