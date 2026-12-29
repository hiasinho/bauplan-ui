# frozen_string_literal: true

require "minitest/autorun"
require "active_model"
require "action_controller"
require "action_view"
require "nokogiri"
require "rack/mock"
require "tmpdir"
require "phlex-rails" if ENV["BAUPLAN_UI_PHLEX_RAILS"] == "1"
require_relative "../lib/bauplan_ui"
module Turbo; end # The helper alone, without booting the engine.
require File.join(Gem::Specification.find_by_name("turbo-rails").full_gem_path, "app/helpers/turbo/frames_helper")

# Template blocks in page, card, dialog, sheet and the layout nodes.
# rails_body_test.rb covers the shell and the shared capture protocol.
class RailsPanelTest < Minitest::Test
  HOSTILE = %q{"><script>alert(1)</script>&amp;}
  OPEN = {ui: :button, label: "Edit room"}.freeze
  NODES = {
    dock: {label: "Discussion", panel: [{ui: :text, text: "Approved"}]},
    popover_panel: {id: "plan-notes", label: "Notes"},
    page: {width: :form, header: [{ui: :page_header, title: "Rooms"}], aside: [{ui: :text, text: "Notes"}], footer: [{ui: :text, text: "End"}]},
    card: {title: "Room", description: "Level 2", actions: [{ui: :button, label: "Print"}], footer: [{ui: :button, label: "Save"}]},
    dialog: {title: "Room", trigger: OPEN, description: "Level 2", footer: [{ui: :button, label: "Cancel", close: true}]},
    sheet: {title: "Room", trigger: OPEN, open: true, side: :start, footer: [{ui: :button, label: "Cancel", close: true}]},
    stack: {gap: :lg, dividers: false, label: "Rooms"},
    cluster: {justify: :end},
    split: {hidden: true},
    grid: {columns: "3", min_cell: :compact}
  }.to_h { |name, props| [name, {ui: name, **props}.freeze] }.freeze

  class Room
    include ActiveModel::Model
    attr_accessor :id, :name
    validates :name, presence: true
    def persisted? = !!id
  end

  TEMPLATES = {
    "layouts/studio" => <<~ERB,
      <!doctype html><html lang="en"><head><title>Rooms</title></head><body class="bpu">
      <%= bauplan_ui ui: :app_shell, brand: {title: "Studio"}, label: "Studio navigation", groups: [{links: [{label: "Rooms", href: "/rooms"}]}] do %>
        <%= yield %>
      <% end %></body></html>
    ERB
    "rooms/index" => <<~ERB,
      <%= bauplan_ui ui: :page, header: [{ui: :page_header, title: "Rooms"}] do %>
        <%= bauplan_ui ui: :grid, columns: "3" do %><%= render partial: "rooms/room", collection: @rooms %><% end %>
        <%= turbo_frame_tag "editor" %>
      <% end %>
    ERB
    "rooms/_room" => <<~ERB,
      <%= bauplan_ui({ui: :card, title: room.name, id: dom_id(room), footer: [
            {ui: :link, label: "Edit", href: "/rooms/\#{room.id}/edit", frame: "editor"}]}, scope: room) do %>
        <p>Room <%= room.id %></p>
        <%= bauplan_ui ui: :dialog, title: "Rename", trigger: {ui: :button, label: "Rename"} do %>
          <%= render "rooms/form", room: room, prefix: :rename %>
        <% end %>
      <% end %>
    ERB
    "rooms/_form" => <<~ERB,
      <%= form_with model: room, url: "/rooms/\#{room.id}", scope: :room, id: dom_id(room, prefix), namespace: dom_id(room, prefix), builder: BauplanUI::FormBuilder do |f| %>
        <%= bauplan_ui ui: :stack do %>
          <%= f.input :name, label: "Name" %>
          <%= bauplan_ui ui: :cluster, justify: :end do %><%= f.submit "Save room" %><% end %>
        <% end %>
      <% end %>
    ERB
    "rooms/edit" => <<~ERB
      <%= turbo_frame_tag "editor" do %>
        <%= bauplan_ui ui: :sheet, title: "Edit room", open: true, footer: [
              {ui: :button, label: "Cancel", close: true},
              {ui: :button, label: "Save and close", type: :submit, form: dom_id(@room, :edit)}] do %>
          <%= render "rooms/form", room: @room, prefix: :edit %>
        <% end %>
      <% end %>
    ERB
  }.freeze

  class RoomsController < ActionController::Base
    helper BauplanUI::Helper, Turbo::FramesHelper
    layout -> { request.headers["Turbo-Frame"] ? false : "studio" }

    def index = @rooms = [Room.new(id: 1, name: HOSTILE), Room.new(id: 2, name: "Workshop")]
    def edit = @room = Room.new(id: 1, name: "Studio & store")

    def update
      @room = Room.new(id: 1, **params.require(:room).permit(:name))
      @room.valid?
      render :edit, status: 422
    end
  end

  def setup
    @view = ActionView::Base.with_empty_template_cache.empty.extend(BauplanUI::Helper, Turbo::FramesHelper)
    @view.define_singleton_method(:protect_against_forgery?) { false }
  end

  def erb(source, **locals) = @view.render(inline: source, locals: locals)
  def parse(html) = Nokogiri::HTML5.fragment(html)
  def lint(html, document: false) = assert_empty(BauplanUI.lint_html(html, document: document))

  def invalid(path, message, &block)
    error = assert_raises(BauplanUI::Invalid, ActionView::Template::Error, &block)
    error = error.cause if error.is_a?(ActionView::Template::Error)
    assert_instance_of BauplanUI::Invalid, error
    assert_equal path, error.path
    assert_match message, error.message
  end

  def request(action, **options)
    Dir.mktmpdir do |dir|
      TEMPLATES.each do |name, source|
        file = File.join(dir, "#{name}.html.erb")
        FileUtils.mkdir_p(File.dirname(file))
        File.write(file, source)
      end
      controller = Class.new(RoomsController) { def self.controller_path = "rooms" }
      controller.view_paths = [dir]
      status, _, body = controller.action(action).call(Rack::MockRequest.env_for("/rooms", **options))
      html = +""
      body.each { |part| html << part }
      [status, html]
    end
  end

  def test_controller_renders_nested_bodies_partials_and_forms
    status, html = request(:index)
    assert_equal 200, status
    lint(html, document: true)
    doc = Nokogiri::HTML5(html)
    assert_equal 1, doc.css("main").size
    assert_empty doc.css("script")
    cards = doc.css("main .bpu-page-body .bpu-region > .bpu-grid > section.bpu-panel")
    assert_equal %w[room_1 room_2].map { |id| "rails_panel_test_#{id}" }, cards.map { |card| card["id"] }
    assert_equal HOSTILE, cards.first.at_css("h2").text
    assert_equal ["Room 1", "Room 2"], cards.map { |card| card.at_css("> p").text }
    cards.each do |card|
      dialog = card.at_css("> .bpu-dialog > dialog")
      assert_equal card.at_css("> .bpu-dialog > button")["commandfor"], dialog["id"]
      assert_match(/\AName/, dialog.at_css("> form > .bpu-stack label").text)
      assert_equal "Edit", card.at_css("> footer > a[data-turbo-frame=editor]").text
    end
    assert doc.at_css(".bpu-region > turbo-frame#editor")
  end

  def test_controller_renders_a_frame_and_redisplays_invalid_input
    frame = {"HTTP_TURBO_FRAME" => "editor"}
    status, html = request(:edit, **frame)
    assert_equal 200, status
    lint(html)
    root = parse(html).element_children
    assert_equal ["turbo-frame"], root.map(&:name)
    dialog = root.first.at_css("> .bpu-overlay > dialog.bpu-sheet[open]")
    form = dialog.at_css("> .bpu-sheet-body > form")
    assert_equal "Studio & store", form.at_css('input[name="room[name]"]')["value"]
    # The typed footer stays outside the native form, so its submit names an owner.
    assert_equal form["id"], dialog.at_css('> footer > button[type="submit"]')["form"]

    status, html = request(:update, method: "PATCH", params: {room: {name: ""}}, **frame)
    assert_equal 422, status
    lint(html)
    input = parse(html).at_css('dialog[open] input[name="room[name]"]')
    assert_equal ["", "true"], [input["value"].to_s, input["aria-invalid"]]
  end

  def test_block_renders_where_the_authored_slot_would
    text = {ui: :text, text: HOSTILE}
    assert_equal BauplanUI::RAILS_BODIES.keys - %w[app_shell sidebar], NODES.keys.map(&:to_s)
    NODES.each do |name, node|
      calls = 0
      expected = @view.bauplan_ui(node.merge(BauplanUI::RAILS_BODIES.fetch(name.to_s) => [text]), scope: "panel")
      actual = @view.bauplan_ui(node, scope: "panel") { calls += 1; @view.bauplan_ui(text) }
      assert_equal expected, actual, name
      assert_equal 1, calls, name
      assert_predicate actual, :html_safe?
      assert_equal HOSTILE, parse(@view.bauplan_ui(node) { HOSTILE }).text[HOSTILE], name
      assert_empty parse(@view.bauplan_ui(node) { HOSTILE }).css("script"), name
    end
  end

  def test_each_layout_child_is_a_direct_child
    %i[stack cluster split grid].each do |name|
      html = erb("<%= bauplan_ui ui: name do %><% 3.times do |i| %><b><%= i %></b><% end %><% end %>", name: name)
      assert_equal %w[0 1 2], parse(html).at_css(".bpu-#{name}").element_children.map(&:text)
    end
  end

  def test_nested_bodies_keep_ids_distinct_and_references_whole
    html = erb(<<~ERB, nodes: NODES)
      <%= bauplan_ui(nodes[:page]) do %>
        <%= bauplan_ui(nodes[:card]) do %>
          <%= bauplan_ui(nodes[:dialog]) do %>
            <%= bauplan_ui(nodes[:sheet]) do %>
              <%= bauplan_ui(ui: :input, label: "Inner", hint: "One") %>
            <% end %>
          <% end %>
          <%= bauplan_ui(nodes[:dialog]) do %><%= bauplan_ui(ui: :input, label: "Second", hint: "Two") %><% end %>
        <% end %>
      <% end %>
    ERB
    lint(html)
    doc = parse(html)
    ids = doc.css("[id]").map { |element| element["id"] }
    assert_equal ids.uniq, ids
    assert_equal 1, doc.css("section.bpu-panel > .bpu-dialog > dialog > .bpu-overlay > dialog input").size
  end

  def test_rejections_happen_before_the_block_runs
    ran = false
    body = proc { ran = true; "x" }
    NODES.each do |name, node|
      slot = BauplanUI::RAILS_BODIES.fetch(name.to_s)
      [[], nil, [{ui: :text, text: "One"}]].each do |value|
        invalid("$.#{slot}", "pass #{slot}: or a block, not both") { @view.bauplan_ui(node.merge(slot => value), &body) }
        invalid("$.#{slot}", "not both") { @view.bauplan_ui(node.merge(slot.to_s => value), &body) }
      end
      invalid("$.class", "unexpected") { @view.bauplan_ui(node.merge(class: "wide"), &body) }
    end
    invalid("$.dividers", "omit dividers") { @view.bauplan_ui(ui: :stack, dividers: true, &body) }
    invalid("$.dividers", "omit dividers") { @view.bauplan_ui({"ui" => "stack", "dividers" => true}, &body) }
    invalid("$.trigger", "provide trigger or open") { @view.bauplan_ui(ui: :dialog, title: "Room", &body) }
    invalid("$.trigger", "non-submitting button") { @view.bauplan_ui(ui: :sheet, title: "Room", trigger: OPEN.merge(type: :submit), &body) }
    invalid("$.title", "required for sheet") { @view.bauplan_ui(ui: :sheet, open: true, &body) }
    # Typed slots do not take template output.
    invalid("$.footer[0]", "expected object with ui") { @view.bauplan_ui(NODES[:card].merge(footer: ["<b>Save</b>".html_safe]), &body) }
    invalid("$.header[0]", "expected object with ui") { @view.bauplan_ui(NODES[:page].merge(header: ["Rooms"]), &body) }
    %i[drawer popover alert_dialog form columns fieldset].each do |name|
      invalid("$", "#{name} takes no block") { @view.bauplan_ui(ui: name, &body) }
    end
    refute ran
    NODES.each { |name, node| invalid("$.#{BauplanUI::RAILS_BODIES.fetch(name.to_s)}", "rendered no content") { @view.bauplan_ui(node) { " " } } }
  end

  def test_interactive_card_keeps_its_action_beside_the_block
    html = erb(<<~ERB)
      <%= bauplan_ui ui: :card, title: "Workshop", href: "/rooms/2" do %>
        <a href="/rooms/2/plan">Plan</a>
        <%= form_with url: "/rooms/2" do |f| %><%= f.text_field :name, "aria-label": "Name" %><%= f.submit "Save" %><% end %>
      <% end %>
    ERB
    lint(html)
    card = parse(html).at_css("section[data-bpu-surface]")
    primary = card.at_css("> a[data-bpu-primary]")
    assert_equal ["/rooms/2", "Workshop"], [primary["href"], primary["aria-label"]]
    assert_empty primary.children
    assert_equal %w[a form], card.element_children.map(&:name).last(2)
    assert_empty card.css("a a, a form, button form, a input, button input")
    ran = false
    invalid("$.label", "provide title or label") { @view.bauplan_ui(ui: :card, href: "/rooms/2") { ran = true; "x" } }
    invalid("$.action", "choose href or action") { @view.bauplan_ui(ui: :card, title: "A", href: "/", action: "room#open") { ran = true; "x" } }
    refute ran
  end

  # Captured markup is opaque to the node checks; the response lint sees it.
  def test_response_lint_reports_forms_nested_through_a_block
    html = erb(<<~ERB)
      <%= form_with url: "/outer" do %>
        <%= bauplan_ui ui: :card do %><%= form_with url: "/inner" do %>x<% end %><% end %>
      <% end %>
    ERB
    assert_equal %w[nested_form], BauplanUI.lint_html(html, document: false).map { |issue| issue[:code] }
  end

  def test_errors_in_a_nested_block_keep_the_host_buffer
    @view.concat("before")
    assert_raises(KeyError) do
      @view.bauplan_ui(NODES[:card]) { @view.bauplan_ui(NODES[:stack]) { @view.concat("lost"); raise KeyError } }
    end
    assert_equal "before", @view.output_buffer.to_s
    invalid("$.label", "required for input") { @view.bauplan_ui(NODES[:card]) { @view.bauplan_ui(ui: :input) } }
  end

  if defined?(Phlex::Rails::SGML)
    class PhlexRoom < Phlex::HTML
      extend Phlex::Rails::HelperMacros
      register_output_helper :bauplan_ui

      def view_template
        bauplan_ui(NODES[:page]) do
          bauplan_ui(ui: :grid) do
            2.times { |i| bauplan_ui(NODES[:card]) { bauplan_ui(NODES[:dialog]) { p(class: "room") { "#{i}#{HOSTILE}" } } } }
          end
        end
        p(id: "after") { "After" }
      end
    end

    def test_phlex_view_with_nested_bodies
      html = PhlexRoom.new.render_in(@view)
      lint(html)
      doc = parse(html)
      assert_equal ["div", "p"], doc.element_children.map(&:name)
      assert_equal ["0#{HOSTILE}", "1#{HOSTILE}"], doc.css(".bpu-grid > .bpu-panel > .bpu-dialog > dialog > p.room").map(&:text)
      assert_empty doc.css("script")
    end
  end
end
