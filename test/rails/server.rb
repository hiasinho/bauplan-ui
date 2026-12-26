# frozen_string_literal: true

# Run bundle exec ruby test/rails/server.rb and open the printed URL.
# /projects/1/edit?declarative=1&theme=dark shows the node version.
# GET /projects/1 returns the persisted state. Press Enter to stop.
ENV["RAILS_ENV"] = "test"
require "tmpdir"
require "rails"
require "active_record/railtie"
require "action_controller/railtie"
require "active_storage/engine"
require "turbo-rails"
require "puma"
require_relative "../../lib/bauplan_ui"

root = Dir.mktmpdir("bauplan-ui-rails-")
at_exit { FileUtils.remove_entry(root) }
ENV["DATABASE_URL"] = "sqlite3:#{root}/test.sqlite3"

class Fixture < Rails::Application
  config.load_defaults 8.1
  config.eager_load = false
  config.secret_key_base = SecureRandom.hex(64)
  config.logger = Logger.new($stderr)
  config.log_level = :error
  config.active_storage.variant_processor = :disabled
  config.action_controller.allow_forgery_protection = true
  config.active_job.queue_adapter = :test
  config.active_storage.service = :disk
end

Fixture.config.root = root
Fixture.config.active_storage.service_configurations = {
  disk: { service: "Disk", root: File.join(root, "storage") }
}
public_dir = File.join(root, "public")
FileUtils.mkdir_p(public_dir)
%w[css js].each { |ext| File.write(File.join(public_dir, "bauplan-ui.#{ext}"), BauplanUI.asset(ext)) }
{ "turbo-rails" => "turbo.min.js", "activestorage" => "activestorage.js" }.each do |gem, file|
  FileUtils.cp(File.join(Gem.loaded_specs.fetch(gem).full_gem_path, "app/assets/javascripts", file), public_dir)
end
FileUtils.cp(File.join(Gem.loaded_specs.fetch("turbo-rails").full_gem_path, "app/assets/javascripts/turbo.min.js.map"), public_dir)
Fixture.routes.append do
  root to: redirect("/projects/1/edit")
  resources :projects, only: [:edit, :update, :show]
end
Fixture.initialize!

ActiveRecord::Migration.verbose = false
require ActiveStorage::Engine.root.join("db/migrate/20170806125915_create_active_storage_tables")
CreateActiveStorageTables.migrate(:up)
ActiveRecord::Schema.define do
  create_table :projects do |t|
    t.string :name
    t.text :description
    t.boolean :public
    t.integer :status
  end
  create_table(:tags) { |t| t.string :name }
  create_join_table :projects, :tags
  create_table :tracks do |t|
    t.references :project
    t.string :title
  end
end

class Project < ActiveRecord::Base
  has_and_belongs_to_many :tags
  has_many :tracks, -> { order(:id) }, inverse_of: :project
  accepts_nested_attributes_for :tracks, allow_destroy: true
  has_one_attached :cover
  enum :status, draft: 0, mastered: 1
  validates :name, presence: true, length: { minimum: 3 }
end

class Track < ActiveRecord::Base
  belongs_to :project
  validates :title, presence: true, length: { minimum: 3 }
end

class Tag < ActiveRecord::Base
  has_and_belongs_to_many :projects
end

I18n.backend.store_translations(:en, helpers: {
  label: { project: { name: "Release name", tag_ids: "Genres",
    description: "Description for listeners on streaming services and in the printed album booklet" } },
  hint: { project: { name: "Use the title as printed on the sleeve." } }
})
project = Project.create!(name: "Blue Meridian", description: "Studio mix", public: true, status: :draft)
project.tags << Tag.create!(name: "Ambient")
Tag.create!(name: "Folk")
%w[Prelude Finale].each { |title| project.tracks.create!(title:) }

class ProjectsController < ActionController::Base
  helper BauplanUI::Helper
  prepend_view_path __dir__
  before_action { @project = Project.find(params[:id]) }

  def edit
  end

  def update
    attributes = params.require(:project).permit(:name, :description, :public, :status, :cover,
      tag_ids: [], tracks_attributes: [:id, :title, :_destroy])
    if @project.update(attributes)
      respond_to do |format|
        format.html { redirect_to edit_project_path(@project, declarative: params[:declarative], theme: params[:theme]), status: :see_other }
        format.turbo_stream { render turbo_stream: turbo_stream.update("result", "Saved #{@project.name}") }
      end
    else
      render :edit, formats: [:html], status: :unprocessable_content
    end
  end

  def show
    render json: @project.as_json(only: %i[name description public status]).merge(
      tags: @project.tags.order(:id).pluck(:name), tracks: @project.tracks.pluck(:id, :title),
      cover: @project.cover.attached? && @project.cover.download)
  end
end

server = Puma::Server.new(Rails.application)
server.add_tcp_listener("127.0.0.1", 0)
server.run
puts "http://127.0.0.1:#{server.connected_ports.first}"
$stdout.flush
$stdin.gets
server.stop(true)
