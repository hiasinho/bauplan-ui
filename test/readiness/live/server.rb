# frozen_string_literal: true

ENV["RAILS_ENV"] = "test"
require "tmpdir"
require "rails"
require "active_record/railtie"
require "action_controller/railtie"
require "action_cable/engine"
require "turbo-rails"
require "puma"
require_relative "../../../lib/bauplan_ui"

root = Dir.mktmpdir("bauplan-ui-live-")
at_exit { FileUtils.remove_entry(root) }
ENV["DATABASE_URL"] = "sqlite3:#{root}/studio.sqlite3"

class LiveStudio < Rails::Application
  config.load_defaults 8.1
  config.eager_load = false
  config.enable_reloading = false
  config.secret_key_base = SecureRandom.hex(64)
  config.logger = Logger.new($stderr)
  config.log_level = :error
  config.action_controller.allow_forgery_protection = true
  config.action_cable.cable = {"adapter" => "async"}
end

LiveStudio.config.root = root
public_dir = File.join(root, "public")
FileUtils.mkdir_p(public_dir)
LiveStudio.initialize!
ActiveRecord::Migration.verbose = false
ActiveRecord::Schema.define do
  create_table :drawings do |t|
    t.string :title, null: false
    t.integer :lock_version, null: false, default: 0
  end
end

class Drawing < ActiveRecord::Base
  validates :title, length: {minimum: 5}
end

Drawing.create!(title: "Roof lantern detail")

# A project opener owns only its content, never the surrounding button.
class DrawingReference < Phlex::HTML
  def initialize(label) = @label = label
  def view_template
    strong { @label }
  end
end

BauplanUI.register_opener :drawing_reference, appearance: :bare do |n|
  render_phlex DrawingReference.new(n[:label])
end

class DrawingsController < ActionController::Base
  protect_from_forgery with: :exception
  helper BauplanUI::Helper
  prepend_view_path __dir__
  before_action { @drawing = Drawing.first! }

  def show
    @saved = @drawing
  end

  def update
    edits = params.expect(drawing: [:title, :lock_version])
    if @drawing.update(edits)
      Turbo::StreamsChannel.broadcast_refresh_to(@drawing)
      render :update
    else
      reject
    end
  rescue ActiveRecord::StaleObjectError
    @drawing.reload
    @drawing.title = edits[:title]
    @drawing.errors.add(:title, "changed since you started. Compare the saved title before editing again.")
    reject
  end

  private

  def reject
    @saved = Drawing.first!
    render :show, formats: [:html], status: :unprocessable_content
  end
end

LiveStudio.routes.draw do
  root "drawings#show"
  patch "/", to: "drawings#update"
end

turbo = Gem.loaded_specs.fetch("turbo-rails").full_gem_path
FileUtils.cp(File.join(turbo, "app/assets/javascripts/turbo.min.js"), public_dir)
%w[js css].each do |ext|
  File.write(File.join(public_dir, "bauplan-ui.#{ext}"), BauplanUI.asset(ext))
end

server = Puma::Server.new(Rails.application)
server.add_tcp_listener("127.0.0.1", 0)
server.run
puts "http://127.0.0.1:#{server.connected_ports.first}"
$stdout.flush
$stdin.gets
server.stop(true)
