# frozen_string_literal: true
require "minitest/autorun"
require "active_model"
require "action_view"
require "action_view/helpers"
require "action_view/testing/resolvers"
require "nokogiri"
require "open3"
require "rbconfig"
require "tempfile"
require_relative "../lib/bauplan_ui"

class WorkflowGuidesTest < Minitest::Test
  def cli(*args)
    Open3.capture3(RbConfig.ruby, File.join(BauplanUI::ROOT, "bin/bauplan-ui"), *args)
  end

  def output(*args)
    out, err, status = cli(*args)
    assert status.success?, err
    out
  end

  def test_details_is_one_object_with_a_complete_component_per_line
    Tempfile.create(["workflow", ".rb"]) do |file|
      file.write <<~'RUBY'
        BauplanUI.register(:room_stamp, kind: :stamp, fits: :content,
          description: "Room \"A\"\nLevel 2") { |_| span { plain "Room" } }
        BauplanUI.compose(:room_card, kind: :group) { |_| {ui: :card, title: "Room", children: []} }
      RUBY
      file.close
      args = ["-r", file.path, "list"]
      details = output(*args, "--details")
      entries = JSON.parse(details)
      lines = details.lines[1...-1].map { |line| JSON.parse("{#{line.chomp.delete_suffix(',')}}") }
      assert_equal entries.map { |name, entry| {name => entry} }, lines
      assert_equal "Room \"A\"\nLevel 2", entries.dig("room_stamp", "summary")
      assert_equal entries.slice("room_stamp"), JSON.parse(output(*args, "--details", "--kind", "stamp"))
      assert_equal "content", entries.dig("room_stamp", "fits")
      selected = entries.select { |_, v| %w[screen layout group].include?(v["kind"]) }
      assert_equal({"kind" => "group"}, selected["room_card"])
      filtered = [*args, "--kind", "screen,layout,group"]
      assert_equal selected, JSON.parse(output(*filtered, "--details"))
      assert_equal selected.transform_values { |v| v["kind"] }, JSON.parse(output(*filtered))
    end
  end

  def test_bad_selectors_fail_with_json_instead_of_returning_the_whole_list
    [%w[list --kind], %w[list --kind screen,], %w[list --kind layuot], %w[guide],
     %w[guide missing], %w[guide actions forms]].each do |args|
      out, err, status = cli(*args)
      refute status.success?, args.inspect
      assert_empty out
      refute_empty JSON.parse(err).fetch("detail")
    end
  end

  def test_guides_are_short_and_reference_real_components_and_examples
    summaries = JSON.parse(output("list", "--details"))
    %w[screens forms overlays actions].each do |topic|
      out = output("guide", topic)
      assert_operator out.bytesize, :<, 4096, topic
      guide = JSON.parse(out)
      assert_equal topic, guide.fetch("workflow")
      if topic == "screens"
        assert_equal BauplanUI::RAILS_BODIES.transform_values(&:to_s), guide.dig("rails", "body_slots")
      end
      assert_includes guide.fetch("checks").join, "Capybara"
      names = guide.fetch("jobs").values.flatten.uniq
      refute_empty names
      assert_equal summaries.slice(*names), guide.fetch("components")
      names.each { |name| assert_equal name, BauplanUI.example(name).fetch("ui") }
      assert_includes guide.dig("lookup", "contract"), "contract NODE --compact"
      assert_includes guide.dig("lookup", "example"), "example NODE"
    end
  end

  def test_guides_lead_to_search_and_primary_action_contracts
    screens = JSON.parse(output("guide", "screens"))
    assert_includes screens.dig("jobs", "compare_loaded_records"), "data_table"
    assert_includes screens.dig("rails", "choose_search"), "GET form (guide forms)"
    table = JSON.parse(output("contract", "data_table", "--compact"))
    assert_equal "bool", table.dig("required", "columns", "list", "optional", "searchable")
    assert_equal "string", table.dig("required", "rows", "list", "row", "optional", "search_text")

    actions = JSON.parse(output("guide", "actions"))
    assert_includes actions.dig("jobs", "record_with_secondary_actions"), "item"
    assert_equal "attrs", JSON.parse(output("contract", "item", "--compact")).dig("optional", "primary_data")
  end

  class Room
    include ActiveModel::Model
    attr_accessor :id, :name
    def persisted? = true
  end

  # Run the shipped snippets with synthetic routes and a failing model, not
  # rewritten copies of their node trees. No project files are loaded here.
  def test_rails_examples_render
    view = ActionView::Base.with_empty_template_cache.empty
    view.extend(BauplanUI::Helper)
    view.define_singleton_method(:rooms_path) { "/rooms" }
    view.define_singleton_method(:archive_room_path) { |room| "/rooms/#{room.id}/archive" }
    view.define_singleton_method(:edit_room_path) { |room| "/rooms/#{room.id}/edit" }
    view.define_singleton_method(:turbo_frame_tag) { |id, &block| tag.turbo_frame(id: id, &block) }
    frame_request = false
    view.define_singleton_method(:turbo_frame_request?) { frame_request }
    view.define_singleton_method(:polymorphic_path) { |*| "/rooms/7" }
    view.define_singleton_method(:protect_against_forgery?) { false }
    room = Room.new(id: 7, name: "West")
    room.errors.add(:name, "already taken")
    view.assign(room: room, rooms: [], time_zones: [
      ["Eastern Time (US & Canada)", "America/New_York"], ["New York", "America/New_York"]
    ])
    render = ->(source) { Nokogiri::HTML5.fragment(view.render(inline: source, locals: {room: room})) }

    screens, forms, overlays, actions = %w[screens forms overlays actions].map do |topic|
      snippets = JSON.parse(output("guide", topic)).fetch("rails")
      view.singleton_class.class_eval(snippets["helper"]) if snippets.key?("helper")
      snippets
    end
    resolver = ActionView::FixtureResolver.new("rooms/_form.html.erb" => overlays.fetch("form"))
    view.lookup_context.prepend_view_paths([resolver])
    screen = render.call(screens["layout"].sub("<%= yield %>", screens["view"]))
    assert_includes screen.at_css("main").text, "No rooms yet"
    view.assign(rooms: [room])
    assert_equal "West", render.call(screens["view"]).at_css('td a[href="/rooms/7/edit"]').text
    table = render.call(screens.fetch("local_search"))
    cells = table.css("tbody td")
    assert_equal ["Amina Lee (pending)", "Owner", "Edit member"], cells.map(&:text)
    assert_equal ["Amina Lee", "", ""], cells.map { |cell| cell["data-bpu-search-text"] }
    assert_empty BauplanUI.lint_html(table.to_html, document: true)
    %w[builder model].each do |key|
      form = render.call(forms[key])
      assert_equal 1, form.css("form").size
      input = form.at_css('input[aria-invalid=true]')
      assert_equal "West", input["value"]
      assert_equal "#{room.model_name.param_key}[name]", input["name"]
      assert form.at_css('button[type="submit"]')
    end
    assert_includes forms.fetch("opt_in"), '<body class="bpu" data-bpu-fields>'
    native = render.call(forms.fetch("external") + forms.fetch("native"))
    assert native.at_css('form#room-filters[method="get"][action="/rooms"] label[for="time_zone"]')
    assert_equal ["Eastern Time (US & Canada)", "New York"], native.css('form#room-filters select#time_zone[name="time_zone"] option[value="America/New_York"]').map(&:text)
    assert native.at_css('form#room-filters input[type="submit"]')
    input = native.at_css('input[name="q"][form="room-filters"]')
    assert input
    assert_empty input.ancestors("form")
    assert_empty BauplanUI.lint_html(native.to_html, document: true)
    index = render.call(overlays["index"] + overlays["target_outside_list"])
    assert_equal "editor", index.at_css("a")["data-turbo-frame"]
    assert_equal "/rooms/7/edit", index.at_css("a")["href"]
    assert index.at_css("turbo-frame#editor:empty")

    page = render.call(overlays.fetch("edit"))
    assert_empty page.css("turbo-frame, dialog")
    assert_equal "Edit room", page.at_css("h1").text
    assert_equal "West", page.at_css('form[action="/rooms/7"] input[aria-invalid=true]')["value"]
    assert_includes page.text, "already taken"
    assert_equal "Cancel", page.at_css('form a[href="/rooms"]:not([data-turbo-frame])').text
    assert page.at_css('form button[type="submit"]')

    frame_request = true
    sheet = render.call(overlays.fetch("edit"))
    assert_overlay_editor(sheet, "turbo-frame#editor dialog[open]", view.dom_id(room, :sheet))
    dialog = render.call(overlays.fetch("dialog"))
    assert_empty dialog.css("turbo-frame, dialog[open]")
    assert_overlay_editor(dialog, "dialog", view.dom_id(room, :dialog))
    panel = dialog.at_css("dialog")
    assert dialog.at_css(%(button[type="button"][command="show-modal"][commandfor="#{panel['id']}"]))
    controls = render.call(%w[navigate stimulus mutate help submit bound_item].map { |key| "<%= #{actions.fetch(key)} %>" }.join)
    assert controls.at_css("#save-note")
    assert controls.at_css('a[href="/rooms"]')
    primary = controls.at_css('a[href="/rooms/7/edit"][data-rooms-target="editLink"]')
    assert_equal "West", primary.text
    row = primary.ancestors("div[data-bpu-surface]").first
    assert_equal "Rooms", row.at_css('a[href="/rooms"]').text
    refute row.key?("data-rooms-target")
    assert controls.at_css('button[aria-label="Edit West room"]')
    assert controls.at_css('button[data-bpu-method="patch"]')
    assert controls.at_css('button[type="submit"][aria-describedby="save-note"]')
  end

  private

  def assert_overlay_editor(fragment, selector, form_id)
    panel = fragment.at_css(selector)
    assert panel, selector
    assert_equal 1, fragment.css("form").size
    form = panel.at_css(%(form##{form_id}[method="post"][action="/rooms/7"]))
    assert form
    assert form.at_css('input[name="_method"][value="patch"]')
    assert_equal "West", form.at_css("input[aria-invalid=true]")["value"]
    assert_includes form.text, "already taken"
    submit = panel.at_css(%(button[type="submit"][form="#{form_id}"]))
    assert_equal "Save room", submit.text
    assert_empty submit.ancestors("form")
    assert_empty BauplanUI.lint_html(fragment.to_html, document: true)
  end
end
