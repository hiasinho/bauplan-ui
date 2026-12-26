# frozen_string_literal: true

# Disposable Rails fixture for test/modules/stream_drafts.cjs. Only delivery of
# the background broadcasts is simulated; saves go through Turbo and Rails.
ENV["RAILS_ENV"] = "test"
require "tmpdir"
require "rails"
require "action_controller/railtie"
require "active_model"
require "turbo-rails"
require "puma"
require_relative "../../lib/bauplan_ui"

class StreamFixture < Rails::Application
  config.load_defaults 8.1
  config.root = Dir.mktmpdir("bauplan-ui-streams-")
  config.eager_load = false
  config.secret_key_base = SecureRandom.hex(64)
  config.logger = Logger.new($stderr)
  config.log_level = :error
end

root = StreamFixture.config.root
at_exit { FileUtils.remove_entry(root) }
public_dir = root.join("public")
FileUtils.mkdir_p(public_dir)
File.write(public_dir.join("bauplan-ui.css"), BauplanUI.asset("css"))
FileUtils.cp(File.expand_path("../../assets/modules/drafts.js", __dir__), public_dir)
FileUtils.cp(Turbo::Engine.root.join("app/assets/javascripts/turbo.min.js"), public_dir)
StreamFixture.routes.append do
  root "cards#edit"
  get "/messages", to: "cards#messages"
  patch "/cards/1", to: "cards#update"
end
StreamFixture.initialize!

class Card
  include ActiveModel::Model
  attr_accessor :title, :lock_version
  def id = 1
  def persisted? = true
  validates :title, length: { minimum: 3 }
end

class CardsController < ActionController::Base
  helper BauplanUI::Helper

  def edit
    @card = Card.new(title: "Original", lock_version: 1)
    render inline: <<~ERB
      <!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
      <%= csrf_meta_tags %>
      <link rel="icon" href="data:,"><link rel="stylesheet" href="/bauplan-ui.css">
      <script type="module" src="/turbo.min.js"></script><script src="/drafts.js" defer></script>
      <body class="bpu"><main style="max-width:40rem;margin:auto;padding:16px"><%= card_html %></main></body>
    ERB
  end

  def messages
    @card = Card.new(title: "Remote", lock_version: 2)
    target = helpers.dom_id(@card)
    background = { method: :morph, data: { preserve_draft: true } }
    replace = ->(**options) { helpers.turbo_stream_action_tag "replace", target: target, **background, **options }
    editor = editor_html
    contents = card_contents(editor)
    card = article(contents)
    messages = {
      replace: replace.call(template: card),
      editor: helpers.turbo_stream_action_tag("replace", target: "edit_card_1", **background, template: editor),
      update: helpers.turbo_stream_action_tag("update", target: target, **background, template: contents),
      multiple: helpers.turbo_stream_action_tag("update", targets: "article", **background, template: contents),
      ordinary: replace.call(template: card, data: {}),
      opt_out: helpers.turbo_stream_action_tag("update", target: target, method: :morph,
        data: { preserve_draft: false }, template: contents),
      plain: replace.call(template: card, method: nil),
      unmarked: replace.call(template: card_html(data: {})),
      anonymous: replace.call(template: card_html(id: nil)),
      no_action: replace.call(template: card_html(url: false)),
      other_id: replace.call(template: card_html(id: "other")),
      other_action: replace.call(template: card_html(url: "/cards/2")),
      ambiguous: replace.call(template: article(card_contents(editor + editor))),
      read_only: replace.call(template: article(card_contents(nil))),
      remove: helpers.turbo_stream_action_tag("remove", target: target)
    }
    # Even a marked broadcast must not hide incoming validation errors.
    @card.errors.add(:title, :taken)
    messages[:invalid] = replace.call(template: card_html)
    @card.title = "Rejected"
    messages[:rejected] = replace.call(template: card_html)
    render json: messages
  end

  def update
    @card = Card.new(params.require(:card).permit(:title, :lock_version))
    @card.title = @card.title.strip
    return head :no_content if @card.valid?

    render turbo_stream: helpers.turbo_stream_action_tag("replace", target: helpers.dom_id(@card),
      method: :morph, template: card_html), status: :unprocessable_content
  end

  private

  def editor_html(id: "edit_card_1", url: "/cards/1", data: { preserve_draft: true })
    helpers.bauplan_ui_form({ ui: :stack, children: [
      { ui: :hidden_field, attribute: :lock_version }, { ui: :input, attribute: :title },
      { ui: :button, type: :submit, label: "Save" }
    ] }, model: @card, scope: @card, id: id, url: url, data: data)
  end

  def card_contents(editor)
    helpers.safe_join([helpers.tag.h2(@card.title), editor, helpers.tag.p("Revision #{@card.lock_version}")])
  end

  def article(contents) = helpers.tag.article(contents, id: helpers.dom_id(@card))
  def card_html(**options) = article(card_contents(editor_html(**options)))
  helper_method :card_html
end

server = Puma::Server.new(Rails.application)
server.add_tcp_listener("127.0.0.1", 0)
server.run
puts "http://127.0.0.1:#{server.connected_ports.first}"
$stdout.flush
$stdin.gets
server.stop(true)
