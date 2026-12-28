# frozen_string_literal: true

# A route-opened edit sheet in a real Rails app: bundle exec ruby test/rails/adaptive_server.rb
# and open the printed URL. Independent of server.rb, which other suites share.
#
#   /objectives                  index; each Edit link loads the "sheet" Turbo Frame
#   /objectives/1/edit           the same sheet opened by the route (full page or frame)
#   /objectives/board            one inline form per record, plus a sheet opened by its own trigger
#   /objectives/1                persisted state as JSON
#
# Query options, carried through every request: theme=dark, morph=1 (a rejected
# save answers with a morphing Turbo Stream instead of a frame document) and
# scope=string|random (explicit string scope, or none as the unstable control).
# draft=1 opts the forms into draft preservation, plain=1 drops refresh="morph"
# from the sheet frame and anonymous=1 drops the row and form IDs on the board.
ENV["RAILS_ENV"] = "test"
require "tmpdir"
require "rails"
require "active_record/railtie"
require "action_controller/railtie"
require "turbo-rails"
require "puma"
require_relative "../../lib/bauplan_ui"

root = Dir.mktmpdir("bauplan-ui-adaptive-")
at_exit { FileUtils.remove_entry(root) }
ENV["DATABASE_URL"] = "sqlite3:#{root}/test.sqlite3"

class AdaptiveFixture < Rails::Application
  config.load_defaults 8.1
  config.eager_load = false
  config.secret_key_base = SecureRandom.hex(64)
  config.logger = Logger.new($stderr)
  config.log_level = :error
  config.action_controller.allow_forgery_protection = true
end

AdaptiveFixture.config.root = root
public_dir = File.join(root, "public")
FileUtils.mkdir_p(public_dir)
# Assembled from the source modules on every boot, never from build/.
%w[css js].each { |ext| File.write(File.join(public_dir, "bauplan-ui.#{ext}"), BauplanUI.asset(ext)) }
turbo = File.join(Gem.loaded_specs.fetch("turbo-rails").full_gem_path, "app/assets/javascripts")
%w[turbo.min.js turbo.min.js.map].each { |file| FileUtils.cp(File.join(turbo, file), public_dir) }
AdaptiveFixture.routes.append do
  root to: redirect("/objectives")
  resources :objectives, only: [:index, :edit, :update, :show] do
    patch :preview, on: :member
    patch :publish, on: :member, to: "objectives#update"
    get :board, on: :collection
  end
end
AdaptiveFixture.initialize!

ActiveRecord::Migration.verbose = false
ActiveRecord::Schema.define do
  create_table :objectives do |t|
    t.string :title
    t.text :description
    t.integer :status
    t.boolean :shared
    t.integer :position, default: 0
  end
end

class Objective < ActiveRecord::Base
  enum :status, on_track: 0, at_risk: 1, done: 2
  normalizes :title, with: ->(title) { title.squish }
  validates :title, presence: true, length: { minimum: 3 }
  validates :description, length: { maximum: 240 }
end

I18n.backend.store_translations(:en, helpers: {
  label: { objective: { title: "Objective", description: "Why it matters", shared: "Visible to the whole company" } },
  hint: { objective: { title: "One outcome, written so the team can tell when it is reached." } }
})
Objective.create!(title: "Halve onboarding time", status: :on_track, shared: true,
  description: "New customers should publish their first release within a day.")
Objective.create!(title: "Reach 40 design partners across independent labels and distributors in Europe",
  status: :at_risk, shared: false, description: "Partners validate pricing before the public launch.")
Objective.create!(title: "Retire the legacy importer", status: :done, shared: true, description: "")

class ObjectivesController < ActionController::Base
  helper BauplanUI::Helper
  prepend_view_path __dir__
  layout -> { turbo_frame_request? ? "turbo_rails/frame" : "adaptive" }
  before_action { @objective = Objective.find(params[:id]) if params[:id] }
  helper_method :options, :sheet_scope, :draft_data, :frame_options

  def index
    @objectives = Objective.order(:position, :id)
  end

  def edit
    @objectives = Objective.order(:position, :id) unless turbo_frame_request?
  end

  def board
    @objectives = Objective.order(:position, :id)
  end

  def preview
    text = "Preview: #{params.require(:objective)[:title]}"
    respond_to do |format|
      format.html { render plain: text }
      format.turbo_stream { render turbo_stream: turbo_stream.update("result", text) }
    end
  end

  def update
    if @objective.update(params.require(:objective).permit(:title, :description, :status, :shared, :position))
      return redirect_to board_objectives_path(options), status: :see_other if params[:board]
      respond_to do |format|
        format.html { redirect_to objectives_path(options), status: :see_other }
        format.turbo_stream do
          render turbo_stream: [
            turbo_stream.replace(@objective, partial: "objective", locals: { objective: @objective },
                                 method: (:morph unless params[:replace_row])),
            # A fresh frame forgets its src. An emptied one would load the sheet again on the next refresh.
            turbo_stream.replace("sheet", helpers.turbo_frame_tag("sheet", **frame_options)),
            turbo_stream.update("result", "Saved #{@objective.title}")
          ]
        end
      end
    elsif params[:morph] && request.accepts.include?(Mime[:turbo_stream])
      render turbo_stream: turbo_stream.replace("sheet", partial: "sheet", method: :morph),
             status: :unprocessable_content
    else
      @objectives = Objective.order(:position, :id) unless turbo_frame_request?
      render :edit, formats: [:html], status: :unprocessable_content
    end
  end

  def show
    render json: @objective.as_json(only: %i[title description status shared])
  end

  private

  def options = params.permit(:theme, :morph, :scope, :draft, :plain, :anonymous, :replace_row).to_h.symbolize_keys
  def draft_data = params[:draft] ? { preserve_draft: true } : {}
  def frame_options = params[:plain] ? {} : { refresh: "morph" }

  # The record scope is the default under test. An explicit string is the
  # documented alternative, and nil keeps the per-render random form scope.
  def sheet_scope
    case params[:scope]
    when "string" then "objective-editor-#{@objective.id}"
    when "random" then nil
    else [:edit, @objective]
    end
  end
end

server = Puma::Server.new(Rails.application)
server.add_tcp_listener("127.0.0.1", 0)
server.run
puts "http://127.0.0.1:#{server.connected_ports.first}"
$stdout.flush
$stdin.gets
server.stop(true)
