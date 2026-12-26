# frozen_string_literal: true
# Archive a drawing in two languages: inline words, menu confirmation and a native-form route.
I18n.load_path += [File.join(__dir__, 'drawings/locales.yml')]
I18n.available_locales = %i[en de]

ActiveRecord::Schema.define do
  create_table :drawings do |t|
    t.string :title, :lead, :revision, null: false
    t.datetime :archived_at
  end
end

class Drawing < ActiveRecord::Base
  validate :still_active, on: :archive

  # A tab opened before someone else archived the drawing must not archive it again.
  def archive
    with_lock do
      self.archived_at = Time.current
      save(context: :archive)
    end
  end

  private

  def still_active
    errors.add(:base, :already_archived) if archived_at_in_database
  end
end

[['Stair core section', 'Noor Haddad', 'C'], ['Roof lantern detail', 'Marek Zielinski', 'B'],
 ['East stair landing', 'Priya Raman', 'A']].each do |title, lead, revision|
  Drawing.create!(title: title, lead: lead, revision: revision)
end

class DrawingsController < ReadinessController
  protect_from_forgery with: :exception
  layout 'drawings/layouts/application'
  around_action { |_, action| I18n.with_locale(params.fetch(:locale, 'en'), &action) }
  before_action { @drawing = Drawing.find(params[:id]) }

  def default_url_options = params[:theme] == "dark" ? {theme: "dark"} : {}

  def show = render(:show)
  def lead = render(:lead)
  def confirm = render(:confirm)

  def archive
    return redirect_to(drawing_path(I18n.locale, @drawing), status: :see_other) if @drawing.archive

    @drawing.restore_attributes
    render :show, status: :unprocessable_content
  end
end

Rails.application.routes.draw do
  root to: redirect('/en/drawings/1')
  scope '/:locale', locale: /en|de/ do
    get 'drawings/:id', to: 'drawings#show', as: :drawing
    get 'drawings/:id/lead', to: 'drawings#lead', as: :lead
    get 'drawings/:id/archive', to: 'drawings#confirm', as: :archive
    post 'drawings/:id/archive', to: 'drawings#archive'
  end
end
