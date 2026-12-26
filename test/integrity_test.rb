require 'minitest/autorun'
require 'nokogiri'
require_relative '../lib/bauplan_ui'

class IntegrityTest < Minitest::Test
  def fragment(tree)
    html = BauplanUI.render(tree)
    assert_equal html, BauplanUI.render(JSON.parse(tree.to_json))
    Nokogiri::HTML5.fragment(html)
  end

  def test_part_ids_respect_explicit_ids_across_siblings_in_either_order
    controls = [{ui: :input, label: 'Title', id: 'title', hint: 'Use the release title.'},
      {ui: :input, label: 'Subtitle', id: 'title-hint'}, {ui: :input, label: 'Auto'},
      {ui: :input, label: 'Reserved', id: 'bpu-root-1'}]
    [controls, controls.reverse].each do |children|
      doc = fragment(ui: :stack, children: children)
      ids = doc.css('[id]').map { |el| el['id'] }
      assert_equal ids.uniq, ids
      assert doc.at_css('input#title-hint')
      help = doc.at_css('input#title')['aria-describedby']
      assert_equal 'Use the release title.', doc.at_css("##{help}").text
    end
  end

  def test_all_generated_parts_remain_linked_when_their_defaults_are_reserved
    %w[multi_select file_upload native_select combobox date_picker data_table progress tabs alert_dialog].each do |ui|
      example = BauplanUI.catalog.fetch(ui).fetch('example')
      parts = fragment(example).css('[id]').map { |e| e['id'] } - [example['id']]
      reserved = parts.map { |id| {ui: :text, text: 'Reserved', id: id} }
      doc = fragment(ui: :stack, children: [example, *reserved])
      ids = doc.css('[id]').map { |e| e['id'] }
      assert_equal ids.uniq, ids, ui
      %w[for aria-controls aria-labelledby aria-describedby popovertarget commandfor].each do |attr|
        doc.css("[#{attr}]").each do |el|
          el[attr].split.each { |id| assert_includes ids - parts, id, "#{ui} #{attr}" }
        end
      end
    end
  end

  def test_component_relationships_win_over_authored_aria_defaults
    combo = BauplanUI.catalog.fetch('combobox')['example'].merge('id' => 'find', 'aria' => {'controls' => 'find-list'})
    summary = BauplanUI.catalog.fetch('error_summary')['example'].merge('id' => 'oops', 'aria' => {'labelledby' => 'oops-title'})
    children = [combo, summary, *%w[find-list oops-title].map { |id| {ui: :text, text: 'Other', id: id} }]
    doc = fragment(ui: :stack, children: children)
    assert_equal doc.at_css('[role=listbox]')['id'], doc.at_css('#find')['aria-controls']
    assert_equal doc.at_css('#oops h2')['id'], doc.at_css('#oops')['aria-labelledby']
  end

  def test_attribute_values_are_text_not_character_references
    text = %q{&amp; &lt; &#10; &copy " < & >}
    doc = fragment(ui: :input, label: text, name: "title", value: text, placeholder: text, data: {note: text})
    assert_equal text, doc.at_css("label").text
    %w[value placeholder data-note].each { |attr| assert_equal text, doc.at_css("input")[attr] }
    link = fragment(ui: :link, label: "Read", href: "?x=1&copy")
    assert_equal "?x=1&copy", link.at_css("a")["href"]
  end

  def test_textarea_preserves_the_first_line_break_and_escapes_text
    ["\n", "\nFirst line", "\r\n\r\nLine", "\rLine", "\n</textarea>&", "regular"].each do |value|
      doc = fragment(ui: :textarea, label: 'Notes', value: value)
      assert_equal value.gsub(/\r\n?/, "\n"), doc.at_css('textarea').text
    end
  end
end
